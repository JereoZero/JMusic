//! JlocalMusic 本机 Agent 控制命令行工具（`jlocal-cli`）。
//!
//! 只负责把固定白名单的命令封装成 JSON 请求，通过 127.0.0.1 发给正在运行的
//! JlocalMusic；不读取数据库、歌曲文件或任何应用配置，也不提供任意命令执行入口。

use std::env;
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{json, Value};

const PROTOCOL_VERSION: u8 = 1;
const RUNTIME_FILE_NAME: &str = "agent-control.json";
// 与主程序 branding.rs 保持一致：Pro 构建（`pro-formats`）读取 Pro 版应用数据目录。
#[cfg(feature = "pro-formats")]
const APP_IDENTIFIER: &str = "com.jlocalmusic.pro";
#[cfg(not(feature = "pro-formats"))]
const APP_IDENTIFIER: &str = "com.jlocalmusic.app";
const AUTO_LAUNCH_TIMEOUT: Duration = Duration::from_secs(25);
const AUTO_LAUNCH_POLL_INTERVAL: Duration = Duration::from_millis(200);

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    match parse_cli(&args) {
        Ok(Outcome::Help) => {
            print!("{HELP_TEXT}");
        }
        Ok(Outcome::Version) => {
            println!("jlocal-cli {}", env!("CARGO_PKG_VERSION"));
        }
        Ok(Outcome::Request { command, args }) => {
            let response = send_request(&command, &args);
            print_response(&response);
        }
        Ok(Outcome::EnsureApp) => {
            let response = ensure_app_running();
            print_response(&response);
        }
        Err(message) => {
            let response = json!({
                "ok": false,
                "error": { "code": "INVALID_ARGUMENT", "message": message }
            });
            println!(
                "{}",
                serde_json::to_string_pretty(&response).unwrap_or_else(|_| "{}".to_string())
            );
            std::process::exit(1);
        }
    }
}

fn print_response(response: &Value) {
    println!(
        "{}",
        serde_json::to_string_pretty(response).unwrap_or_else(|_| {
            "{\"ok\":false,\"error\":{\"code\":\"INTERNAL\",\"message\":\"响应格式化失败\"}}"
                .to_string()
        })
    );
    let ok = response.get("ok").and_then(Value::as_bool).unwrap_or(false);
    if !ok {
        std::process::exit(1);
    }
}

#[derive(Debug, PartialEq)]
enum Outcome {
    Help,
    Version,
    Request {
        command: String,
        args: Value,
    },
    /// 仅由 CLI 本地执行：启动 / 唤起应用并等待界面就绪，不发送控制命令。
    EnsureApp,
}

fn parse_cli(args: &[String]) -> Result<Outcome, String> {
    let Some(first) = args.first().map(String::as_str) else {
        return Ok(Outcome::Help);
    };
    let rest = &args[1..];
    match first {
        "help" | "--help" | "-h" => Ok(Outcome::Help),
        "version" | "--version" | "-V" => Ok(Outcome::Version),
        "status" => {
            expect_no_args("status", rest)?;
            Ok(request("status", json!({})))
        }
        "search" => parse_search(rest),
        "playlists" => parse_playlists(rest),
        "artists" => parse_artists(rest),
        "albums" => parse_albums(rest),
        "view" => parse_view(rest),
        "sidebar" => parse_sidebar(rest),
        "queue" => parse_queue(rest),
        "current" => parse_current(rest),
        "locate" => {
            expect_no_args("locate", rest)?;
            Ok(request("locate_current", json!({})))
        }
        "app" => parse_app(rest),
        "play" => parse_play(rest),
        "pause" | "resume" | "toggle" | "next" | "prev" => {
            expect_no_args(first, rest)?;
            Ok(request(first, json!({})))
        }
        "volume" => parse_volume(rest),
        "seek" => parse_seek(rest),
        "forward" => parse_relative_seek(rest, true),
        "backward" => parse_relative_seek(rest, false),
        "mode" => parse_mode(rest),
        "lyrics" => parse_lyrics(rest),
        "mini" => parse_mini(rest),
        other => Err(format!(
            "未知命令：{other}。可用 `jlocal-cli help` 查看全部白名单命令"
        )),
    }
}

fn request(command: &str, args: Value) -> Outcome {
    Outcome::Request {
        command: command.to_string(),
        args,
    }
}

fn expect_no_args(command: &str, rest: &[String]) -> Result<(), String> {
    if rest.is_empty() {
        Ok(())
    } else {
        Err(format!("命令 `{command}` 不接受额外参数"))
    }
}

fn parse_search(rest: &[String]) -> Result<Outcome, String> {
    let mut query_parts: Vec<String> = Vec::new();
    let mut limit: usize = 10;
    let mut i = 0;
    while i < rest.len() {
        if rest[i] == "--limit" {
            let value = rest
                .get(i + 1)
                .ok_or_else(|| "`--limit` 缺少数值".to_string())?;
            limit = value
                .parse::<usize>()
                .map_err(|_| "`--limit` 必须是整数".to_string())?;
            if !(1..=20).contains(&limit) {
                return Err("`--limit` 必须在 1-20 之间".to_string());
            }
            i += 2;
        } else {
            query_parts.push(rest[i].clone());
            i += 1;
        }
    }
    let query = query_parts.join(" ").trim().to_string();
    if query.is_empty() {
        return Err("用法：jlocal-cli search <关键词> [--limit N]".to_string());
    }
    Ok(request("search", json!({ "query": query, "limit": limit })))
}

fn parse_playlists(rest: &[String]) -> Result<Outcome, String> {
    match rest.first().map(String::as_str) {
        Some("list") => {
            expect_no_args("playlists list", &rest[1..])?;
            Ok(request("playlists_list", json!({})))
        }
        Some("open") => {
            let usage = "用法：jlocal-cli playlists open <歌单ID或名称>";
            let playlist = parse_plain_name(&rest[1..], usage)?;
            Ok(request("playlists_open", json!({ "playlist": playlist })))
        }
        Some("show") => {
            let id = rest.get(1).ok_or_else(|| {
                "用法：jlocal-cli playlists show <歌单ID> [--limit N]".to_string()
            })?;
            let mut limit: usize = 100;
            let mut i = 2;
            while i < rest.len() {
                if rest[i] == "--limit" {
                    let value = rest
                        .get(i + 1)
                        .ok_or_else(|| "`--limit` 缺少数值".to_string())?;
                    limit = value
                        .parse::<usize>()
                        .map_err(|_| "`--limit` 必须是整数".to_string())?;
                    if !(1..=200).contains(&limit) {
                        return Err("`--limit` 必须在 1-200 之间".to_string());
                    }
                    i += 2;
                } else {
                    return Err("`playlists show` 参数无效".to_string());
                }
            }
            Ok(request(
                "playlists_show",
                json!({ "playlist_id": id, "limit": limit }),
            ))
        }
        _ => Err(
            "用法：jlocal-cli playlists list | playlists show <歌单ID> [--limit N] | playlists open <歌单ID或名称>"
                .to_string(),
        ),
    }
}

fn parse_view(rest: &[String]) -> Result<Outcome, String> {
    if rest.len() != 1 {
        return Err(
            "用法：jlocal-cli view <liked|history|local|albums|artists|playlists|hidden|settings>"
                .to_string(),
        );
    }
    let view = rest[0].as_str();
    if !matches!(
        view,
        "liked" | "history" | "local" | "albums" | "artists" | "playlists" | "hidden" | "settings"
    ) {
        return Err(
            "界面必须是 liked、history、local、albums、artists、playlists、hidden 或 settings"
                .to_string(),
        );
    }
    Ok(request("view_open", json!({ "view": view })))
}

fn parse_sidebar(rest: &[String]) -> Result<Outcome, String> {
    match (rest.first().map(String::as_str), rest.len()) {
        (Some("collapse"), 1) => Ok(request("sidebar_set", json!({ "collapsed": true }))),
        (Some("expand"), 1) => Ok(request("sidebar_set", json!({ "collapsed": false }))),
        (Some("toggle"), 1) => Ok(request("sidebar_toggle", json!({}))),
        _ => Err("用法：jlocal-cli sidebar collapse | expand | toggle".to_string()),
    }
}

fn parse_queue(rest: &[String]) -> Result<Outcome, String> {
    match (rest.first().map(String::as_str), rest.len()) {
        (Some("open"), 1) => Ok(request("queue_set", json!({ "open": true }))),
        (Some("close"), 1) => Ok(request("queue_set", json!({ "open": false }))),
        (Some("toggle"), 1) => Ok(request("queue_toggle", json!({}))),
        _ => Err("用法：jlocal-cli queue open | close | toggle".to_string()),
    }
}

fn parse_current(rest: &[String]) -> Result<Outcome, String> {
    match rest.first().map(String::as_str) {
        Some("like") => {
            expect_no_args("current like", &rest[1..])?;
            Ok(request("current_like", json!({})))
        }
        Some("unlike") => {
            expect_no_args("current unlike", &rest[1..])?;
            Ok(request("current_unlike", json!({})))
        }
        Some("hide") => {
            expect_no_args("current hide", &rest[1..])?;
            Ok(request("current_hide", json!({})))
        }
        Some("unhide") => {
            expect_no_args("current unhide", &rest[1..])?;
            Ok(request("current_unhide", json!({})))
        }
        Some("add") => {
            let usage = "用法：jlocal-cli current add <歌单ID或名称>";
            let playlist = parse_plain_name(&rest[1..], usage)?;
            Ok(request(
                "current_add_to_playlist",
                json!({ "playlist": playlist }),
            ))
        }
        _ => Err(
            "用法：jlocal-cli current like | unlike | hide | unhide | add <歌单ID或名称>"
                .to_string(),
        ),
    }
}

fn parse_app(rest: &[String]) -> Result<Outcome, String> {
    match rest {
        [action] if action == "open" => Ok(Outcome::EnsureApp),
        _ => Err("用法：jlocal-cli app open".to_string()),
    }
}

fn parse_list_query(
    tokens: &[String],
    usage: &str,
    default_limit: usize,
    max_limit: usize,
) -> Result<(String, usize), String> {
    let mut query_parts: Vec<String> = Vec::new();
    let mut limit = default_limit;
    let mut i = 0;
    while i < tokens.len() {
        if tokens[i] == "--limit" {
            let value = tokens
                .get(i + 1)
                .ok_or_else(|| "`--limit` 缺少数值".to_string())?;
            limit = value
                .parse::<usize>()
                .map_err(|_| "`--limit` 必须是整数".to_string())?;
            if !(1..=max_limit).contains(&limit) {
                return Err(format!("`--limit` 必须在 1-{max_limit} 之间"));
            }
            i += 2;
        } else if tokens[i].starts_with("--") {
            return Err(usage.to_string());
        } else {
            query_parts.push(tokens[i].clone());
            i += 1;
        }
    }
    Ok((query_parts.join(" ").trim().to_string(), limit))
}

fn parse_plain_name(tokens: &[String], usage: &str) -> Result<String, String> {
    if tokens.is_empty() || tokens.iter().any(|token| token.starts_with("--")) {
        return Err(usage.to_string());
    }
    let name = tokens.join(" ").trim().to_string();
    if name.is_empty() {
        return Err(usage.to_string());
    }
    Ok(name)
}

fn parse_name_and_limit(
    tokens: &[String],
    usage: &str,
    default_limit: usize,
    max_limit: usize,
) -> Result<(String, usize), String> {
    let mut name_parts: Vec<String> = Vec::new();
    let mut limit = default_limit;
    let mut i = 0;
    while i < tokens.len() {
        if tokens[i] == "--limit" {
            let value = tokens
                .get(i + 1)
                .ok_or_else(|| "`--limit` 缺少数值".to_string())?;
            limit = value
                .parse::<usize>()
                .map_err(|_| "`--limit` 必须是整数".to_string())?;
            if !(1..=max_limit).contains(&limit) {
                return Err(format!("`--limit` 必须在 1-{max_limit} 之间"));
            }
            i += 2;
        } else if tokens[i].starts_with("--") {
            return Err(usage.to_string());
        } else {
            name_parts.push(tokens[i].clone());
            i += 1;
        }
    }
    let name = name_parts.join(" ").trim().to_string();
    if name.is_empty() {
        return Err(usage.to_string());
    }
    Ok((name, limit))
}

fn parse_album_query(
    tokens: &[String],
    allow_limit: bool,
    default_limit: usize,
    max_limit: usize,
    usage: &str,
) -> Result<(String, String, usize), String> {
    let mut album_parts: Vec<String> = Vec::new();
    let mut artist: Option<String> = None;
    let mut limit = default_limit;
    let mut i = 0;
    while i < tokens.len() {
        match tokens[i].as_str() {
            "--limit" => {
                if !allow_limit {
                    return Err(usage.to_string());
                }
                let value = tokens
                    .get(i + 1)
                    .ok_or_else(|| "`--limit` 缺少数值".to_string())?;
                limit = value
                    .parse::<usize>()
                    .map_err(|_| "`--limit` 必须是整数".to_string())?;
                if !(1..=max_limit).contains(&limit) {
                    return Err(format!("`--limit` 必须在 1-{max_limit} 之间"));
                }
                i += 2;
            }
            "--artist" => {
                if artist.is_some() {
                    return Err(usage.to_string());
                }
                let value = tokens
                    .get(i + 1)
                    .map(String::as_str)
                    .map(str::trim)
                    .filter(|value| !value.is_empty() && !value.starts_with("--"))
                    .ok_or_else(|| usage.to_string())?;
                artist = Some(value.to_string());
                i += 2;
            }
            token if token.starts_with("--") => return Err(usage.to_string()),
            token => {
                album_parts.push(token.to_string());
                i += 1;
            }
        }
    }
    let album = album_parts.join(" ").trim().to_string();
    if album.is_empty() {
        return Err(usage.to_string());
    }
    Ok((album, artist.unwrap_or_default(), limit))
}

fn parse_artists(rest: &[String]) -> Result<Outcome, String> {
    match rest.first().map(String::as_str) {
        Some("list") => {
            let usage = "用法：jlocal-cli artists list [关键词] [--limit N]";
            let (query, limit) = parse_list_query(&rest[1..], usage, 30, 100)?;
            Ok(request(
                "artists_list",
                json!({ "query": query, "limit": limit }),
            ))
        }
        Some("show") => {
            let usage = "用法：jlocal-cli artists show <歌手> [--limit N]";
            let (artist, limit) = parse_name_and_limit(&rest[1..], usage, 100, 200)?;
            Ok(request(
                "artists_show",
                json!({ "artist": artist, "limit": limit }),
            ))
        }
        Some("open") => {
            let usage = "用法：jlocal-cli artists open <歌手>";
            let artist = parse_plain_name(&rest[1..], usage)?;
            Ok(request("artist_open", json!({ "artist": artist })))
        }
        _ => Err("用法：jlocal-cli artists list [关键词] [--limit N] | artists show <歌手> [--limit N] | artists open <歌手>".to_string()),
    }
}

fn parse_albums(rest: &[String]) -> Result<Outcome, String> {
    match rest.first().map(String::as_str) {
        Some("list") => {
            let usage = "用法：jlocal-cli albums list [关键词] [--limit N]";
            let (query, limit) = parse_list_query(&rest[1..], usage, 30, 100)?;
            Ok(request(
                "albums_list",
                json!({ "query": query, "limit": limit }),
            ))
        }
        Some("show") => {
            let usage = "用法：jlocal-cli albums show <专辑> [--artist 歌手] [--limit N]";
            let (album, artist, limit) =
                parse_album_query(&rest[1..], true, 100, 200, usage)?;
            Ok(request(
                "albums_show",
                json!({ "album": album, "artist": artist, "limit": limit }),
            ))
        }
        Some("open") => {
            let usage = "用法：jlocal-cli albums open <专辑> [--artist 歌手]";
            let (album, artist, _) =
                parse_album_query(&rest[1..], false, 100, 200, usage)?;
            Ok(request(
                "album_open",
                json!({ "album": album, "artist": artist }),
            ))
        }
        _ => Err("用法：jlocal-cli albums list [关键词] [--limit N] | albums show <专辑> [--artist 歌手] [--limit N] | albums open <专辑> [--artist 歌手]".to_string()),
    }
}

fn parse_play(rest: &[String]) -> Result<Outcome, String> {
    match (
        rest.first().map(String::as_str),
        rest.get(1).map(String::as_str),
        rest.len(),
    ) {
        (Some("song"), Some(id), 2) => Ok(request("play_song", json!({ "song_id": id }))),
        (Some("playlist"), Some(id), 2) => {
            Ok(request("play_playlist", json!({ "playlist_id": id })))
        }
        _ => {
            match rest.first().map(String::as_str) {
                Some("artist") => {
                    let usage = "用法：jlocal-cli play artist <歌手>";
                    let artist = parse_plain_name(&rest[1..], usage)?;
                    Ok(request("play_artist", json!({ "artist": artist })))
                }
                Some("album") => {
                    let usage = "用法：jlocal-cli play album <专辑> [--artist 歌手]";
                    let (album, artist, _) =
                        parse_album_query(&rest[1..], false, 100, 200, usage)?;
                    Ok(request(
                        "play_album",
                        json!({ "album": album, "artist": artist }),
                    ))
                }
                _ => Err("用法：jlocal-cli play song <歌曲ID> | play playlist <歌单ID> | play artist <歌手> | play album <专辑> [--artist 歌手]".to_string()),
            }
        }
    }
}

fn parse_volume(rest: &[String]) -> Result<Outcome, String> {
    match rest.first().map(String::as_str) {
        Some("set") => {
            if rest.len() != 2 {
                return Err("用法：jlocal-cli volume set <0-100>".to_string());
            }
            let percent = rest[1]
                .parse::<u8>()
                .map_err(|_| "音量必须是 0-100 的整数".to_string())?;
            if percent > 100 {
                return Err("音量必须在 0-100 之间".to_string());
            }
            Ok(request("volume_set", json!({ "percent": percent })))
        }
        Some(direction @ ("up" | "down")) => {
            if rest.len() > 2 {
                return Err(format!(
                    "用法：jlocal-cli volume {direction} [步长 1-100，默认 5]"
                ));
            }
            let step: i16 = match rest.get(1) {
                Some(value) => value
                    .parse::<i16>()
                    .map_err(|_| "音量步长必须是整数".to_string())?,
                None => 5,
            };
            if !(1..=100).contains(&step) {
                return Err("音量步长必须在 1-100 之间".to_string());
            }
            let delta = if direction == "down" { -step } else { step };
            Ok(request("volume_adjust", json!({ "delta": delta })))
        }
        Some("mute") if rest.len() == 1 => Ok(request("mute_set", json!({ "muted": true }))),
        Some("unmute") if rest.len() == 1 => Ok(request("mute_set", json!({ "muted": false }))),
        Some("toggle") if rest.len() == 1 => Ok(request("mute_toggle", json!({}))),
        _ => Err(
            "用法：jlocal-cli volume set <0-100> | volume up [步长] | volume down [步长] | volume mute | unmute | toggle"
                .to_string(),
        ),
    }
}

fn parse_seek(rest: &[String]) -> Result<Outcome, String> {
    if rest.len() != 1 {
        return Err("用法：jlocal-cli seek <秒|mm:ss|+增量|-增量>".to_string());
    }
    let raw = rest[0].trim();
    let (relative, body): (bool, String) = match raw.strip_prefix('+') {
        Some(body) => (true, body.to_string()),
        None => match raw.strip_prefix('-') {
            Some(body) => (true, format!("-{body}")),
            None => (false, raw.to_string()),
        },
    };
    let seconds = parse_seconds(&body)?;
    if relative {
        if seconds == 0.0 {
            return Err("相对跳转秒数不能为 0".to_string());
        }
        Ok(request("seek_rel", json!({ "delta_seconds": seconds })))
    } else {
        if seconds < 0.0 {
            return Err("绝对跳转秒数不能为负，请使用 `-10` 表示后退".to_string());
        }
        Ok(request("seek_abs", json!({ "seconds": seconds })))
    }
}

fn parse_relative_seek(rest: &[String], forward: bool) -> Result<Outcome, String> {
    let command = if forward { "forward" } else { "backward" };
    if rest.len() > 1 {
        return Err(format!("用法：jlocal-cli {command} [秒数，默认 20]"));
    }
    let seconds = match rest.first() {
        Some(value) => parse_seconds(value.trim())?,
        None => 20.0,
    };
    if !seconds.is_finite() || seconds <= 0.0 || seconds > 86_400.0 {
        return Err("秒数必须是 0 到 86400 之间的正数".to_string());
    }
    let delta = if forward { seconds } else { -seconds };
    Ok(request("seek_rel", json!({ "delta_seconds": delta })))
}

fn parse_seconds(raw: &str) -> Result<f64, String> {
    let trimmed = raw.trim().trim_end_matches('s');
    if trimmed.is_empty() {
        return Err("缺少时间数值".to_string());
    }
    if trimmed.contains(':') {
        let negative = trimmed.starts_with('-');
        let body = trimmed.trim_start_matches(['-', '+']);
        let parts: Vec<&str> = body.split(':').collect();
        if parts.len() > 3 || parts.iter().any(|part| part.is_empty()) {
            return Err("时间格式无效，应类似 90、1:30 或 1:02:03".to_string());
        }
        let mut total = 0.0_f64;
        for (index, part) in parts.iter().enumerate() {
            let value = part
                .parse::<f64>()
                .map_err(|_| "时间格式无效".to_string())?;
            if !value.is_finite() || value < 0.0 || (index > 0 && value >= 60.0) {
                return Err("时间格式无效".to_string());
            }
            total = total * 60.0 + value;
        }
        return Ok(if negative { -total } else { total });
    }
    let value = trimmed
        .parse::<f64>()
        .map_err(|_| "时间必须是数字或 mm:ss 格式".to_string())?;
    if !value.is_finite() {
        return Err("时间必须是有限数字".to_string());
    }
    Ok(value)
}

fn parse_mode(rest: &[String]) -> Result<Outcome, String> {
    match (rest.first().map(String::as_str), rest.get(1), rest.len()) {
        (Some("next"), None, 1) => Ok(request("mode_next", json!({}))),
        (Some("set"), Some(mode), 2) => {
            if !matches!(mode.as_str(), "list" | "loop" | "shuffle" | "hot") {
                return Err("播放模式必须是 list、loop、shuffle 或 hot".to_string());
            }
            Ok(request("mode_set", json!({ "mode": mode })))
        }
        _ => Err("用法：jlocal-cli mode set <list|loop|shuffle|hot> | mode next".to_string()),
    }
}

fn parse_lyrics(rest: &[String]) -> Result<Outcome, String> {
    match (rest.first().map(String::as_str), rest.get(1), rest.len()) {
        (Some("open"), None, 1) => Ok(request("lyrics_open", json!({}))),
        (Some("close"), None, 1) => Ok(request("lyrics_close", json!({}))),
        (Some("style"), Some(style), 2) => {
            let style: u8 = style
                .parse::<u8>()
                .map_err(|_| "歌词样式必须是 1、2、3、4、6 或 7".to_string())?;
            if !matches!(style, 1 | 2 | 3 | 4 | 6 | 7) {
                return Err("歌词样式必须是 1、2、3、4、6 或 7".to_string());
            }
            Ok(request("lyrics_style", json!({ "style": style })))
        }
        _ => Err("用法：jlocal-cli lyrics open | close | style <1|2|3|4|6|7>".to_string()),
    }
}

fn parse_mini(rest: &[String]) -> Result<Outcome, String> {
    match (
        rest.first().map(String::as_str),
        rest.get(1).map(String::as_str),
        rest.len(),
    ) {
        (Some("enter"), None, 1) => Ok(request("mini_enter", json!({}))),
        (Some("exit"), None, 1) => Ok(request("mini_exit", json!({}))),
        (Some("lyrics"), Some(action @ ("on" | "off")), 2) => {
            let command = if action == "on" {
                "mini_lyrics_open"
            } else {
                "mini_lyrics_close"
            };
            Ok(request(command, json!({})))
        }
        (Some("queue"), Some(action @ ("on" | "off" | "toggle")), 2) => {
            let command = match action {
                "on" => "mini_queue_open",
                "off" => "mini_queue_close",
                _ => "mini_queue_toggle",
            };
            Ok(request(command, json!({})))
        }
        _ => Err(
            "用法：jlocal-cli mini enter | mini exit | mini lyrics on | mini lyrics off | mini queue on | mini queue off | mini queue toggle"
                .to_string(),
        ),
    }
}

fn runtime_candidates() -> Vec<PathBuf> {
    if let Ok(explicit) = env::var("JLOCAL_AGENT_RUNTIME_FILE") {
        if !explicit.trim().is_empty() {
            return vec![PathBuf::from(explicit)];
        }
    }
    let mut candidates = Vec::new();
    if let Ok(dir) = env::var("JLOCAL_DATA_DIR") {
        if !dir.trim().is_empty() {
            candidates.push(PathBuf::from(dir).join(RUNTIME_FILE_NAME));
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = env::var("HOME") {
            candidates.push(
                PathBuf::from(home)
                    .join("Library/Application Support")
                    .join(APP_IDENTIFIER)
                    .join(RUNTIME_FILE_NAME),
            );
        }
    }
    #[cfg(target_os = "windows")]
    {
        for key in ["APPDATA", "LOCALAPPDATA"] {
            if let Ok(base) = env::var(key) {
                candidates.push(
                    PathBuf::from(base)
                        .join(APP_IDENTIFIER)
                        .join(RUNTIME_FILE_NAME),
                );
            }
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(base) = env::var("XDG_DATA_HOME") {
            candidates.push(
                PathBuf::from(base)
                    .join(APP_IDENTIFIER)
                    .join(RUNTIME_FILE_NAME),
            );
        } else if let Ok(home) = env::var("HOME") {
            candidates.push(
                PathBuf::from(home)
                    .join(".local/share")
                    .join(APP_IDENTIFIER)
                    .join(RUNTIME_FILE_NAME),
            );
        }
        if let Ok(home) = env::var("HOME") {
            candidates.push(
                PathBuf::from(home)
                    .join(".config")
                    .join(APP_IDENTIFIER)
                    .join(RUNTIME_FILE_NAME),
            );
        }
    }
    candidates
}

fn find_runtime_file() -> Result<PathBuf, String> {
    let candidates = runtime_candidates();
    for path in &candidates {
        if path.is_file() {
            return Ok(path.clone());
        }
    }
    Err("找不到运行中的 JlocalMusic 控制信息，应用可能未启动".to_string())
}

fn cli_error(code: &str, message: impl Into<String>) -> Value {
    json!({
        "ok": false,
        "error": { "code": code, "message": message.into() }
    })
}

fn is_app_not_running(response: &Value) -> bool {
    response
        .get("error")
        .and_then(|error| error.get("code"))
        .and_then(Value::as_str)
        == Some("APP_NOT_RUNNING")
}

#[derive(Debug, Clone, PartialEq)]
struct RuntimeEndpoint {
    port: u16,
    token: String,
    ready: bool,
}

fn parse_runtime_endpoint(raw: &str) -> Result<RuntimeEndpoint, String> {
    let info: Value =
        serde_json::from_str(raw).map_err(|_| "JlocalMusic 控制信息格式无效".to_string())?;
    let port = info.get("port").and_then(Value::as_u64).unwrap_or(0);
    let token = info
        .get("token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let ready = info
        .get("ready")
        .and_then(Value::as_bool)
        .ok_or_else(|| "JlocalMusic 控制信息缺少 ready 状态".to_string())?;
    if !(1..=65535).contains(&port) || token.is_empty() {
        return Err("JlocalMusic 控制信息缺少端口或令牌".to_string());
    }
    Ok(RuntimeEndpoint {
        port: port as u16,
        token,
        ready,
    })
}

fn try_read_runtime_endpoint() -> Option<RuntimeEndpoint> {
    let path = find_runtime_file().ok()?;
    let raw = std::fs::read_to_string(path).ok()?;
    parse_runtime_endpoint(&raw).ok()
}

fn tcp_reachable(port: u16) -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok()
}

fn auto_launch_enabled() -> bool {
    let explicit_runtime = env::var("JLOCAL_AGENT_RUNTIME_FILE")
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false);
    let disabled = env::var("JLOCAL_AGENT_NO_AUTOLAUNCH")
        .map(|value| matches!(value.trim(), "1" | "true" | "TRUE" | "yes"))
        .unwrap_or(false);
    !explicit_runtime && !disabled
}

#[cfg(target_os = "macos")]
fn macos_bundle_path(exe: &std::path::Path) -> Option<PathBuf> {
    let macos_dir = exe.parent()?;
    if macos_dir.file_name()?.to_str()? != "MacOS" {
        return None;
    }
    let contents_dir = macos_dir.parent()?;
    if contents_dir.file_name()?.to_str()? != "Contents" {
        return None;
    }
    let bundle = contents_dir.parent()?;
    if bundle.extension().and_then(|ext| ext.to_str()) == Some("app") && bundle.is_dir() {
        Some(bundle.to_path_buf())
    } else {
        None
    }
}

/// 只允许启动随本 CLI 一起分发的 JlocalMusic：macOS 走同 bundle 的 .app，其他平台启动同目录主程序。
fn launch_app_process() -> Result<(), String> {
    let exe = env::current_exe().map_err(|e| format!("无法定位 jlocal-cli 路径: {e}"))?;
    // 如果用户把 CLI 软链到 PATH，解析回真实位置再找同 bundle / 同目录的主程序
    let exe = exe.canonicalize().unwrap_or(exe);

    #[cfg(target_os = "macos")]
    {
        if let Some(bundle) = macos_bundle_path(&exe) {
            let status = Command::new("/usr/bin/open")
                .arg(&bundle)
                .status()
                .map_err(|e| format!("调用 open 启动 JlocalMusic 失败: {e}"))?;
            if status.success() {
                return Ok(());
            }
            return Err(format!(
                "open 启动 JlocalMusic 失败（退出码 {:?}）",
                status.code()
            ));
        }
    }

    let main_name = if cfg!(target_os = "windows") {
        "jlocal.exe"
    } else {
        "jlocal"
    };
    let main_exe = exe.with_file_name(main_name);
    if !main_exe.is_file() {
        return Err(format!("找不到 JlocalMusic 主程序: {}", main_exe.display()));
    }
    let mut command = Command::new(&main_exe);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("启动 JlocalMusic 失败: {e}"))
}

/// 等待应用控制服务与前端界面都就绪（冷启动时运行文件先 ready=false，前端监听就绪后改写为 true）。
fn wait_for_app_ready() -> bool {
    let started = Instant::now();
    loop {
        if let Some(endpoint) = try_read_runtime_endpoint() {
            if endpoint.ready && tcp_reachable(endpoint.port) {
                return true;
            }
        }
        if started.elapsed() >= AUTO_LAUNCH_TIMEOUT {
            return false;
        }
        thread::sleep(AUTO_LAUNCH_POLL_INTERVAL);
    }
}

/// `jlocal-cli app open`：已运行则直接返回，未运行则唤起并等待界面就绪。
fn ensure_app_running() -> Value {
    if let Some(endpoint) = try_read_runtime_endpoint() {
        if tcp_reachable(endpoint.port) {
            if !endpoint.ready && auto_launch_enabled() && !wait_for_app_ready() {
                return cli_error(
                    "APP_LAUNCH_TIMEOUT",
                    "JlocalMusic 已启动，但等待界面就绪超时",
                );
            }
            return json!({
                "ok": true,
                "data": { "app_running": true, "launched": false }
            });
        }
    }
    if !auto_launch_enabled() {
        return cli_error(
            "APP_NOT_RUNNING",
            "JlocalMusic 未运行，且当前环境禁用了自动唤起",
        );
    }
    if let Err(message) = launch_app_process() {
        return cli_error("APP_LAUNCH_FAILED", message);
    }
    if wait_for_app_ready() {
        json!({
            "ok": true,
            "data": { "app_running": true, "launched": true }
        })
    } else {
        cli_error(
            "APP_LAUNCH_TIMEOUT",
            "已尝试启动 JlocalMusic，但等待界面就绪超时，请检查应用是否能正常打开",
        )
    }
}

fn send_request_once(command: &str, args: &Value) -> Value {
    let runtime_file = match find_runtime_file() {
        Ok(path) => path,
        Err(message) => return cli_error("APP_NOT_RUNNING", message),
    };
    let raw = match std::fs::read_to_string(&runtime_file) {
        Ok(raw) => raw,
        Err(_) => {
            return cli_error(
                "APP_NOT_RUNNING",
                "无法读取 JlocalMusic 运行信息，请确认应用正在运行",
            )
        }
    };
    let endpoint = match parse_runtime_endpoint(&raw) {
        Ok(endpoint) => endpoint,
        Err(message) => return cli_error("PROTOCOL_ERROR", message),
    };

    let address = SocketAddr::from(([127, 0, 0, 1], endpoint.port));
    let mut stream = match TcpStream::connect_timeout(&address, Duration::from_secs(2)) {
        Ok(stream) => stream,
        Err(_) => {
            return cli_error(
                "APP_NOT_RUNNING",
                "无法连接正在运行的 JlocalMusic，应用可能已退出或未启动",
            )
        }
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));

    let payload = json!({
        "protocol": PROTOCOL_VERSION,
        "token": endpoint.token,
        "command": command,
        "args": args,
    });
    let mut line = payload.to_string();
    line.push('\n');
    if stream.write_all(line.as_bytes()).is_err() {
        return cli_error("APP_NOT_RUNNING", "向 JlocalMusic 发送控制请求失败");
    }
    let _ = stream.flush();

    let mut reader = BufReader::new(stream);
    let mut response_line = String::new();
    match reader.read_line(&mut response_line) {
        Ok(0) => cli_error("PROTOCOL_ERROR", "JlocalMusic 未返回控制结果"),
        Ok(_) => match serde_json::from_str::<Value>(response_line.trim()) {
            Ok(value) if value.get("ok").is_some() => value,
            _ => cli_error("PROTOCOL_ERROR", "JlocalMusic 返回了无法解析的结果"),
        },
        Err(_) => cli_error("TIMEOUT", "等待 JlocalMusic 响应超时"),
    }
}

/// 发送控制命令；应用未启动时自动唤起、等待界面与曲库就绪后重试一次。
fn send_request(command: &str, args: &Value) -> Value {
    if auto_launch_enabled() {
        if let Some(endpoint) = try_read_runtime_endpoint() {
            // 应用刚启动、前端尚未就绪：先等就绪再发，避免事件发在监听注册之前丢失
            if !endpoint.ready && tcp_reachable(endpoint.port) {
                let _ = wait_for_app_ready();
            }
        }
    }

    let first = send_request_once(command, args);
    if !is_app_not_running(&first) || !auto_launch_enabled() {
        return first;
    }

    if let Err(message) = launch_app_process() {
        return cli_error(
            "APP_LAUNCH_FAILED",
            format!("JlocalMusic 未运行，且自动唤起失败：{message}"),
        );
    }
    if !wait_for_app_ready() {
        return cli_error(
            "APP_LAUNCH_TIMEOUT",
            "已尝试启动 JlocalMusic，但等待界面就绪超时，请检查应用是否能正常打开",
        );
    }
    let second = send_request_once(command, args);
    if is_app_not_running(&second) {
        cli_error(
            "APP_LAUNCH_TIMEOUT",
            "JlocalMusic 已启动，但控制服务暂不可用，请稍后重试",
        )
    } else {
        second
    }
}

const HELP_TEXT: &str = "\
jlocal-cli — JlocalMusic 本机 Agent 控制命令行（只提供固定白名单命令）

所有命令输出 JSON：成功为 {\"ok\":true,\"data\":...}，失败为 {\"ok\":false,\"error\":{\"code\":\"...\",\"message\":\"...\"}}，失败时退出码为 1。
JlocalMusic 未启动时，CLI 会自动唤起应用并等待界面与曲库就绪后再执行当前命令。

应用
  jlocal-cli app open                           打开 / 唤起 JlocalMusic 并等待界面就绪（已运行则不重复启动）

只读查询
  jlocal-cli status                             查看播放状态、当前歌曲、进度、音量、播放模式、歌词与 mini 状态
  jlocal-cli search <关键词> [--limit N]        搜索歌曲/歌手/专辑（N 为 1-20，默认 10）
  jlocal-cli playlists list                     查看歌单列表（含内置「我喜欢」，歌单ID 为 liked）
  jlocal-cli playlists show <歌单ID> [--limit N] 查看歌单中的歌曲（默认最多 100 首；我喜欢用 liked）
  jlocal-cli artists list [关键词] [--limit N]  查看/搜索歌手（默认最多 30 个，返回 artist_id）
  jlocal-cli artists show <歌手> [--limit N]    查看歌手信息与歌曲（歌手可为姓名或 artist_id）
  jlocal-cli albums list [关键词] [--limit N]   查看/搜索专辑（默认最多 30 张）
  jlocal-cli albums show <专辑> [--artist 歌手] [--limit N] 查看专辑信息与歌曲

界面切换（效果等同点击侧栏 / 切换按钮 / 卡片，不模拟鼠标）
  jlocal-cli view <liked|history|local|albums|artists|playlists|hidden|settings>
                                                进入喜欢 / 播放历史 / 本地 / 专辑(专辑tab) / 歌手tab / 歌单 / 已隐藏 / 设置界面
  jlocal-cli playlists open <歌单ID或名称>      进入并停留在该歌单详情（我喜欢用 liked，进入喜欢界面）
  jlocal-cli artists open <歌手>                进入并停留在该歌手详情界面
  jlocal-cli albums open <专辑> [--artist 歌手] 进入并停留在该专辑详情界面
  jlocal-cli sidebar collapse | expand | toggle 收起 / 展开 / 切换左侧栏（等同点击侧栏底部按钮）
  jlocal-cli queue open | close | toggle        打开 / 关闭 / 切换播放队列面板（不改队列内容；mini 中打开会先退出 mini）
  jlocal-cli locate                             定位到正在播放（歌曲 / 专辑 / 歌手 / 歌单；mini、全屏歌词界面、设置页不可用）

播放控制
  jlocal-cli play song <歌曲ID>                 只播放指定歌曲（队列替换为这一首）
  jlocal-cli play playlist <歌单ID>             播放整个歌单（从第一首开始；我喜欢用 play playlist liked）
  jlocal-cli play artist <歌手>                 进入歌手详情并播放其全部歌曲（队列为可见歌曲，停留歌手页）
  jlocal-cli play album <专辑> [--artist 歌手]  进入专辑详情并播放整张专辑（停留专辑详情页）
  jlocal-cli pause | resume | toggle            暂停 / 继续 / 切换播放暂停
  jlocal-cli next | prev                        下一首 / 上一首
  jlocal-cli volume set <0-100>                 设置音量百分比
  jlocal-cli volume up [步长]                   调高音量（默认 +5）
  jlocal-cli volume down [步长]                 调低音量（默认 -5）
  jlocal-cli volume mute | unmute | toggle      静音 / 取消静音 / 切换静音
  jlocal-cli seek <秒|mm:ss>                    跳到指定位置，例如 90、1:30
  jlocal-cli seek +20 | seek -10                相对当前位置前进/后退（秒，也支持 +1:00）
  jlocal-cli forward [秒]                       快进，默认 20 秒
  jlocal-cli backward [秒]                      后退，默认 20 秒
  jlocal-cli mode set <list|loop|shuffle|hot>   切换播放模式：顺序 / 单曲循环 / 随机 / 随机热播
  jlocal-cli mode next                          按 顺序→单曲循环→随机→随机热播 循环切换

当前歌曲操作（仅作用于正在播放的单首歌曲；不操作本地文件）
  jlocal-cli current like | unlike              喜欢 / 取消喜欢正在播放的歌曲
  jlocal-cli current hide | unhide              在软件内隐藏 / 恢复正在播放的歌曲（不删除本地文件）
  jlocal-cli current add <歌单ID或名称>         把正在播放的歌曲加入已有歌单

界面模式
  jlocal-cli lyrics open | close                打开 / 关闭歌词界面（普通歌词页；mini 中作用于 mini 歌词，不退出 mini）
  jlocal-cli lyrics style <1|2|3|4|6|7>         打开全屏歌词界面并切到样式 1 / 2 / 3 / 4 / 6 / 7（会退出 mini）
  jlocal-cli mini enter | exit                  进入 / 退出 mini 模式
  jlocal-cli mini lyrics on | off               打开 / 关闭 mini 专辑底部歌词（on 会自动进入 mini）
  jlocal-cli mini queue on | off | toggle       打开 / 关闭 / 切换 mini 专辑底部正在播放列表（on 会自动进入 mini；与 mini 歌词互斥）

  jlocal-cli help                               显示本帮助
  jlocal-cli version                            显示版本

说明：JlocalMusic 在代码层只接受上述命令；任何删除歌单或本地歌曲文件、写入、修改设置、队列内容增删改、歌单增删改（加入正在播放歌曲除外）、文件/代码访问或未列出的命令都会被拒绝。
";

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Result<Outcome, String> {
        let owned: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        parse_cli(&owned)
    }

    fn assert_request(args: &[&str], command: &str, expected_args: Value) {
        let parsed = parse(args).expect("should parse");
        assert_eq!(
            parsed,
            Outcome::Request {
                command: command.to_string(),
                args: expected_args
            }
        );
    }

    #[test]
    fn help_and_version() {
        assert_eq!(parse(&[]).unwrap(), Outcome::Help);
        assert_eq!(parse(&["help"]).unwrap(), Outcome::Help);
        assert_eq!(parse(&["--version"]).unwrap(), Outcome::Version);
        assert_eq!(parse(&["app", "open"]).unwrap(), Outcome::EnsureApp);
    }

    #[test]
    fn parses_query_and_playback_commands() {
        assert_request(&["status"], "status", json!({}));
        assert_request(
            &["search", "周杰伦", "晴天", "--limit", "5"],
            "search",
            json!({"query": "周杰伦 晴天", "limit": 5}),
        );
        assert_request(&["playlists", "list"], "playlists_list", json!({}));
        assert_request(
            &["playlists", "show", "p1", "--limit", "50"],
            "playlists_show",
            json!({"playlist_id": "p1", "limit": 50}),
        );
        assert_request(
            &["playlists", "open", "通勤"],
            "playlists_open",
            json!({"playlist": "通勤"}),
        );
        assert_request(
            &["playlists", "open", "liked"],
            "playlists_open",
            json!({"playlist": "liked"}),
        );
        assert_request(
            &["play", "song", "s1"],
            "play_song",
            json!({"song_id": "s1"}),
        );
        assert_request(
            &["play", "playlist", "p1"],
            "play_playlist",
            json!({"playlist_id": "p1"}),
        );
        assert_request(
            &["play", "playlist", "liked"],
            "play_playlist",
            json!({"playlist_id": "liked"}),
        );
        for cmd in ["pause", "resume", "toggle", "next", "prev"] {
            assert_request(&[cmd], cmd, json!({}));
        }
        for view in [
            "liked",
            "history",
            "local",
            "albums",
            "artists",
            "playlists",
            "hidden",
            "settings",
        ] {
            assert_request(&["view", view], "view_open", json!({"view": view}));
        }
        assert_request(
            &["artists", "list"],
            "artists_list",
            json!({"query": "", "limit": 30}),
        );
        assert_request(
            &["artists", "list", "王嘉尔", "--limit", "10"],
            "artists_list",
            json!({"query": "王嘉尔", "limit": 10}),
        );
        assert_request(
            &["artists", "show", "王嘉尔", "--limit", "30"],
            "artists_show",
            json!({"artist": "王嘉尔", "limit": 30}),
        );
        assert_request(
            &["artists", "open", "王嘉尔"],
            "artist_open",
            json!({"artist": "王嘉尔"}),
        );
        assert_request(
            &["albums", "list"],
            "albums_list",
            json!({"query": "", "limit": 30}),
        );
        assert_request(
            &[
                "albums",
                "show",
                "黑马",
                "--artist",
                "李荣浩",
                "--limit",
                "20",
            ],
            "albums_show",
            json!({"album": "黑马", "artist": "李荣浩", "limit": 20}),
        );
        assert_request(
            &["albums", "open", "黑马", "--artist", "李荣浩"],
            "album_open",
            json!({"album": "黑马", "artist": "李荣浩"}),
        );
        assert_request(
            &["play", "artist", "王嘉尔"],
            "play_artist",
            json!({"artist": "王嘉尔"}),
        );
        assert_request(
            &["play", "album", "黑马", "--artist", "李荣浩"],
            "play_album",
            json!({"album": "黑马", "artist": "李荣浩"}),
        );
    }

    #[test]
    fn parses_volume_progress_and_mode_commands() {
        assert_request(
            &["volume", "set", "65"],
            "volume_set",
            json!({"percent": 65}),
        );
        assert_request(&["volume", "up"], "volume_adjust", json!({"delta": 5}));
        assert_request(
            &["volume", "down", "15"],
            "volume_adjust",
            json!({"delta": -15}),
        );
        assert_request(&["volume", "mute"], "mute_set", json!({"muted": true}));
        assert_request(&["volume", "unmute"], "mute_set", json!({"muted": false}));
        assert_request(&["volume", "toggle"], "mute_toggle", json!({}));
        assert_request(
            &["sidebar", "collapse"],
            "sidebar_set",
            json!({"collapsed": true}),
        );
        assert_request(
            &["sidebar", "expand"],
            "sidebar_set",
            json!({"collapsed": false}),
        );
        assert_request(&["sidebar", "toggle"], "sidebar_toggle", json!({}));
        assert_request(&["queue", "open"], "queue_set", json!({"open": true}));
        assert_request(&["queue", "close"], "queue_set", json!({"open": false}));
        assert_request(&["queue", "toggle"], "queue_toggle", json!({}));
        assert_request(&["locate"], "locate_current", json!({}));
        assert_request(&["current", "like"], "current_like", json!({}));
        assert_request(&["current", "unlike"], "current_unlike", json!({}));
        assert_request(&["current", "hide"], "current_hide", json!({}));
        assert_request(&["current", "unhide"], "current_unhide", json!({}));
        assert_request(
            &["current", "add", "通勤"],
            "current_add_to_playlist",
            json!({"playlist": "通勤"}),
        );
        assert_request(
            &["current", "add", "我的", "歌单"],
            "current_add_to_playlist",
            json!({"playlist": "我的 歌单"}),
        );
        assert_request(&["seek", "90"], "seek_abs", json!({"seconds": 90.0}));
        assert_request(&["seek", "1:30"], "seek_abs", json!({"seconds": 90.0}));
        assert_request(&["seek", "1:02:03"], "seek_abs", json!({"seconds": 3723.0}));
        assert_request(&["seek", "+20"], "seek_rel", json!({"delta_seconds": 20.0}));
        assert_request(
            &["seek", "-10"],
            "seek_rel",
            json!({"delta_seconds": -10.0}),
        );
        assert_request(&["forward"], "seek_rel", json!({"delta_seconds": 20.0}));
        assert_request(
            &["backward", "15"],
            "seek_rel",
            json!({"delta_seconds": -15.0}),
        );
        assert_request(
            &["mode", "set", "loop"],
            "mode_set",
            json!({"mode": "loop"}),
        );
        assert_request(
            &["mode", "set", "shuffle"],
            "mode_set",
            json!({"mode": "shuffle"}),
        );
        assert_request(&["mode", "next"], "mode_next", json!({}));
        assert_request(
            &["lyrics", "style", "2"],
            "lyrics_style",
            json!({"style": 2}),
        );
        assert_request(&["lyrics", "open"], "lyrics_open", json!({}));
        assert_request(&["mini", "enter"], "mini_enter", json!({}));
        assert_request(&["mini", "exit"], "mini_exit", json!({}));
        assert_request(&["mini", "lyrics", "on"], "mini_lyrics_open", json!({}));
        assert_request(&["mini", "lyrics", "off"], "mini_lyrics_close", json!({}));
        assert_request(&["mini", "queue", "on"], "mini_queue_open", json!({}));
        assert_request(&["mini", "queue", "off"], "mini_queue_close", json!({}));
        assert_request(&["mini", "queue", "toggle"], "mini_queue_toggle", json!({}));
    }

    #[test]
    fn rejects_unknown_and_invalid_commands() {
        assert!(parse(&["delete", "playlist", "p1"]).is_err());
        assert!(parse(&["exec", "rm"]).is_err());
        assert!(parse(&["volume", "set", "101"]).is_err());
        assert!(parse(&["volume", "set"]).is_err());
        assert!(parse(&["seek", "+0"]).is_err());
        assert!(parse(&["seek", "1:99"]).is_err());
        assert!(parse(&["mode", "set", "random"]).is_err());
        assert_eq!(
            parse(&["lyrics", "style", "4"]).unwrap(),
            request("lyrics_style", json!({"style": 4}))
        );
        assert_eq!(
            parse(&["lyrics", "style", "6"]).unwrap(),
            request("lyrics_style", json!({"style": 6}))
        );
        assert_eq!(
            parse(&["lyrics", "style", "7"]).unwrap(),
            request("lyrics_style", json!({"style": 7}))
        );
        assert!(parse(&["lyrics", "style", "5"]).is_err());
        assert!(parse(&["mini", "lyrics"]).is_err());
        assert!(parse(&["mini", "lyrics", "toggle"]).is_err());
        assert!(parse(&["mini", "queue"]).is_err());
        assert!(parse(&["mini", "queue", "invalid"]).is_err());
        assert!(parse(&["sidebar", "hide"]).is_err());
        assert!(parse(&["sidebar", "toggle", "extra"]).is_err());
        assert!(parse(&["queue", "clear"]).is_err());
        assert!(parse(&["queue", "open", "extra"]).is_err());
        assert!(parse(&["locate", "extra"]).is_err());
        assert!(parse(&["current"]).is_err());
        assert!(parse(&["current", "delete"]).is_err());
        assert!(parse(&["current", "like", "extra"]).is_err());
        assert!(parse(&["current", "add"]).is_err());
        assert!(parse(&["current", "add", "--name", "通勤"]).is_err());
        assert!(parse(&["volume", "mute", "extra"]).is_err());
        assert!(parse(&["play", "song"]).is_err());
        assert!(parse(&["status", "extra"]).is_err());
        assert!(parse(&["view", "mini"]).is_err());
        assert!(parse(&["view"]).is_err());
        assert!(parse(&["app"]).is_err());
        assert!(parse(&["app", "close"]).is_err());
        assert!(parse(&["app", "open", "extra"]).is_err());
        assert!(parse(&["playlists", "open"]).is_err());
        assert!(parse(&["playlists", "open", "--name", "通勤"]).is_err());
        assert!(parse(&["artists", "show"]).is_err());
        assert!(parse(&["artists", "list", "--limit", "101"]).is_err());
        assert!(parse(&["albums", "show", "黑马", "--limit", "201"]).is_err());
        assert!(parse(&["play", "album"]).is_err());
        assert!(parse(&["play", "album", "黑马", "--artist"]).is_err());
    }

    #[test]
    fn parses_runtime_endpoint_ready_flag() {
        let ready = parse_runtime_endpoint(
            r#"{"protocol":1,"port":4321,"token":"tok","pid":1,"ready":true}"#,
        )
        .unwrap();
        assert_eq!(
            ready,
            RuntimeEndpoint {
                port: 4321,
                token: "tok".to_string(),
                ready: true
            }
        );
        assert!(
            parse_runtime_endpoint(r#"{"protocol":1,"port":4321,"token":"tok","pid":1}"#).is_err()
        );
        assert!(parse_runtime_endpoint(r#"{"port":0,"token":""}"#).is_err());
        assert!(parse_runtime_endpoint("not json").is_err());
    }

    #[test]
    fn sends_json_request_over_loopback_and_reads_response() {
        use std::net::TcpListener;
        use std::thread;

        let dir = tempfile::tempdir().unwrap();
        let runtime_file = dir.path().join("agent-control.json");
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::fs::write(
            &runtime_file,
            serde_json::to_vec(&json!({
                "protocol": 1,
                "port": port,
                "token": "test-token",
                "pid": std::process::id(),
                "ready": true
            }))
            .unwrap(),
        )
        .unwrap();

        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            let request: Value = serde_json::from_str(line.trim()).unwrap();
            assert_eq!(request["protocol"], 1);
            assert_eq!(request["token"], "test-token");
            assert_eq!(request["command"], "seek_rel");
            assert_eq!(request["args"], json!({"delta_seconds": 20.0}));
            stream
                .write_all(b"{\"ok\":true,\"data\":{\"progress_seconds\":120.0}}\n")
                .unwrap();
            stream.flush().unwrap();
        });

        std::env::set_var("JLOCAL_AGENT_RUNTIME_FILE", &runtime_file);
        let response = send_request("seek_rel", &json!({"delta_seconds": 20.0}));
        std::env::remove_var("JLOCAL_AGENT_RUNTIME_FILE");
        server.join().unwrap();

        assert_eq!(response["ok"], true);
        assert_eq!(response["data"]["progress_seconds"], 120.0);
    }
}
