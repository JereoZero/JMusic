//! 专辑归属身份（与前端 `src/utils/artistNames.ts` / `src/utils/albums.ts` 同口径）。
//!
//! 封面回退只允许「归一化专辑名 + 专辑归属主歌手」相同的曲目复用，
//! 避免同名专辑跨歌手串图，同时让合作曲（feat. / 多歌手标签）仍能回归主歌手专辑。

const UNKNOWN_ARTIST: &str = "未知歌手";
const UNKNOWN_ALBUM: &str = "未知专辑";

const COLLAB_MARKERS: [&str; 5] = ["featuring", "feat", "ft", "vs", "with"];
const VERSION_KEYWORDS: [&str; 9] = [
    "珍藏版",
    "纪念版",
    "首版",
    "再版",
    "特别版",
    "豪华版",
    "限定版",
    "典藏版",
    "正式版",
];

fn is_unknown_placeholder(raw: &str, placeholder: &str) -> bool {
    raw.eq_ignore_ascii_case(placeholder)
}

fn is_ascii_word_char(ch: Option<char>) -> bool {
    ch.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn is_cjk(ch: char) -> bool {
    ('\u{3400}'..='\u{9fff}').contains(&ch)
}

fn display_artist_name(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || is_unknown_placeholder(trimmed, "Unknown Artist") {
        UNKNOWN_ARTIST.to_string()
    } else {
        trimmed.to_string()
    }
}

fn explicit_album_artist(album_artist: Option<&str>) -> Option<&str> {
    let raw = album_artist?.trim();
    if raw.is_empty() || is_unknown_placeholder(raw, "Unknown Artist") {
        None
    } else {
        Some(raw)
    }
}

fn strip_trailing_collab_marker(raw: &str) -> &str {
    let trimmed = raw.trim_end();
    let lower = trimmed.to_ascii_lowercase();
    for marker in COLLAB_MARKERS {
        for with_dot in [true, false] {
            let suffix = if with_dot {
                format!("{marker}.")
            } else {
                marker.to_string()
            };
            if !lower.ends_with(&suffix) {
                continue;
            }
            let cut = trimmed.len() - suffix.len();
            let boundary_ok = !is_ascii_word_char(trimmed[..cut].chars().next_back());
            if boundary_ok {
                return trimmed[..cut].trim_end();
            }
        }
    }
    trimmed
}

/// 返回合作连词后需要跳过的字节数（`feat. ` / `with ` 等）。
fn match_collab_marker(rest: &str) -> Option<usize> {
    for marker in COLLAB_MARKERS {
        let bytes = rest.as_bytes();
        if bytes.len() < marker.len()
            || !bytes[..marker.len()].eq_ignore_ascii_case(marker.as_bytes())
        {
            continue;
        }
        let mut idx = marker.len();
        if bytes.get(idx) == Some(&b'.') {
            idx += 1;
        }
        let mut consumed_whitespace = false;
        while let Some(ch) = rest[idx..].chars().next() {
            if ch.is_whitespace() {
                consumed_whitespace = true;
                idx += ch.len_utf8();
            } else {
                break;
            }
        }
        if consumed_whitespace {
            return Some(idx);
        }
    }
    None
}

fn split_collab_parts(raw: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut start = 0usize;
    let mut i = 0usize;
    while i < raw.len() {
        let ch = raw[i..].chars().next().expect("valid char boundary");
        let ch_len = ch.len_utf8();
        if matches!(ch, '、' | ',' | '，' | ';' | '；' | '&' | '＆' | '×') {
            parts.push(raw[start..i].to_string());
            i += ch_len;
            start = i;
            continue;
        }
        if ch.is_ascii_alphabetic() && !is_ascii_word_char(raw[..i].chars().next_back()) {
            if let Some(skip) = match_collab_marker(&raw[i..]) {
                parts.push(raw[start..i].to_string());
                i += skip;
                start = i;
                continue;
            }
        }
        i += ch_len;
    }
    parts.push(raw[start..].to_string());
    parts
}

fn is_short_acronym_part(part: &str) -> bool {
    let mut count = 0usize;
    for ch in part.chars() {
        count += 1;
        if count > 3 {
            return false;
        }
        if !(ch.is_ascii_uppercase() || ch.is_ascii_digit() || matches!(ch, '&' | '.' | '\'' | '-'))
        {
            return false;
        }
    }
    count > 0
}

fn split_slash_artists(part: &str) -> Vec<String> {
    let normalized = part.trim().replace('／', "/");
    if !normalized.contains('/') {
        return vec![normalized];
    }
    let lower = normalized.to_lowercase();
    if lower == "ac/dc" || lower == "m/a/r/r/s" {
        return vec![normalized];
    }
    let pieces: Vec<&str> = normalized
        .split('/')
        .map(str::trim)
        .filter(|piece| !piece.is_empty())
        .collect();
    if pieces.len() >= 2
        && pieces.iter().all(|piece| is_short_acronym_part(piece))
        && pieces.iter().any(|piece| piece.chars().count() >= 2)
    {
        return vec![normalized];
    }
    pieces.into_iter().map(str::to_string).collect()
}

fn parse_artists(artist: Option<&str>) -> Vec<String> {
    let raw = artist.unwrap_or("").trim();
    if raw.is_empty() {
        return vec![UNKNOWN_ARTIST.to_string()];
    }
    let stripped = strip_trailing_collab_marker(raw);
    let mut seen = std::collections::HashSet::new();
    let mut result = Vec::new();
    for part in split_collab_parts(stripped) {
        for piece in split_slash_artists(&part) {
            let piece = piece.trim();
            if piece.is_empty() {
                continue;
            }
            let display = display_artist_name(piece);
            if seen.insert(display.to_lowercase()) {
                result.push(display);
            }
        }
    }
    if result.is_empty() {
        vec![UNKNOWN_ARTIST.to_string()]
    } else {
        result
    }
}

fn strip_version_suffix(value: &str) -> Option<String> {
    let trimmed = value.trim_end();
    let last = trimmed.chars().next_back()?;
    if !matches!(last, ')' | ']') {
        return None;
    }
    let close_len = last.len_utf8();
    let body = &trimmed[..trimmed.len() - close_len];
    let open_idx = body.char_indices().rev().find_map(|(idx, ch)| {
        if matches!(ch, '(' | '[') {
            Some(idx)
        } else {
            None
        }
    })?;
    let inside = &body[open_idx + 1..];
    if inside.chars().any(|ch| matches!(ch, '(' | ')' | '[' | ']')) {
        return None;
    }
    let contains_keyword = VERSION_KEYWORDS
        .iter()
        .any(|keyword| inside.contains(keyword))
        || inside.to_ascii_lowercase().contains("master");
    if !contains_keyword {
        return None;
    }
    Some(body[..open_idx].trim_end().to_string())
}

fn tighten_cjk_comma_spacing(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    let mut out = String::with_capacity(value.len());
    let mut i = 0usize;
    while i < chars.len() {
        let ch = chars[i];
        if is_cjk(ch) {
            let mut j = i + 1;
            while j < chars.len() && chars[j].is_whitespace() {
                j += 1;
            }
            if j < chars.len() && chars[j] == ',' {
                let mut k = j + 1;
                while k < chars.len() && chars[k].is_whitespace() {
                    k += 1;
                }
                if k < chars.len() && is_cjk(chars[k]) {
                    out.push(ch);
                    out.push(',');
                    out.push(chars[k]);
                    i = k + 1;
                    continue;
                }
            }
        }
        out.push(ch);
        i += 1;
    }
    out
}

fn normalize_album_name(raw: &str) -> String {
    let mut value = raw
        .trim()
        .replace('，', ",")
        .replace('（', "(")
        .replace('）', ")");
    loop {
        let Some(stripped) = strip_version_suffix(&value) else {
            break;
        };
        if stripped == value {
            break;
        }
        value = stripped;
    }
    tighten_cjk_comma_spacing(&value).trim().to_string()
}

fn display_album_name(album: Option<&str>) -> String {
    let raw = album.unwrap_or("").trim();
    if raw.is_empty() || is_unknown_placeholder(raw, "Unknown Album") {
        UNKNOWN_ALBUM.to_string()
    } else {
        let normalized = normalize_album_name(raw);
        if normalized.is_empty() {
            UNKNOWN_ALBUM.to_string()
        } else {
            normalized
        }
    }
}

/// 专辑归属主歌手键（小写）：优先有效 `album_artist`，否则取 `artist` 第一位主歌手。
pub(crate) fn album_owner_key(artist: Option<&str>, album_artist: Option<&str>) -> String {
    let source = explicit_album_artist(album_artist).or(artist);
    let primary = parse_artists(source)
        .into_iter()
        .next()
        .unwrap_or_else(|| UNKNOWN_ARTIST.to_string());
    primary.to_lowercase()
}

/// 封面回退候选行：`(path, cover, album, artist, album_artist)`。
pub(crate) type AlbumCoverCandidateRow = (String, String, String, String, Option<String>);

/// 在同一专辑身份键的候选行中挑选回退封面：完整 `artist` 相同优先，其次保持行顺序。
///
/// 调用方必须先把候选集合限定为与当前歌曲相同的 [`album_identity_key`]。
/// `current_path` 自身的行始终跳过，避免把当前歌曲已有封面当回退。
pub(crate) fn pick_album_cover_candidate(
    current_path: &str,
    current_artist: &str,
    candidates: &[AlbumCoverCandidateRow],
) -> Option<String> {
    let mut first = None;
    for (path, cover, _album, artist, _album_artist) in candidates {
        if path == current_path {
            continue;
        }
        if artist == current_artist {
            return Some(cover.clone());
        }
        if first.is_none() {
            first = Some(cover.clone());
        }
    }
    first
}

/// 专辑身份不含空专辑：空专辑不参与同专辑封面回退。
pub(crate) fn album_identity_key(
    album: Option<&str>,
    artist: Option<&str>,
    album_artist: Option<&str>,
) -> Option<String> {
    let raw_album = album?.trim();
    if raw_album.is_empty() {
        return None;
    }
    let album_key = display_album_name(Some(raw_album)).to_lowercase();
    let owner_key = album_owner_key(artist, album_artist);
    Some(format!("{album_key}\u{0}{owner_key}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_artists_matches_frontend_split_rules() {
        assert_eq!(parse_artists(Some("周杰伦")), vec!["周杰伦"]);
        assert_eq!(
            parse_artists(Some("周杰伦、费玉清")),
            vec!["周杰伦", "费玉清"]
        );
        assert_eq!(
            parse_artists(Some("周杰伦 / 费玉清")),
            vec!["周杰伦", "费玉清"]
        );
        assert_eq!(
            parse_artists(Some("周杰伦 feat. 费玉清")),
            vec!["周杰伦", "费玉清"]
        );
        assert_eq!(parse_artists(Some("周杰伦 feat.")), vec!["周杰伦"]);
        assert_eq!(parse_artists(Some("AC/DC")), vec!["AC/DC"]);
        assert_eq!(parse_artists(Some("M/A/R/R/S")), vec!["M/A/R/R/S"]);
        assert_eq!(parse_artists(Some("Daft Punk")), vec!["Daft Punk"]);
        assert_eq!(
            parse_artists(Some("Simon and Garfunkel")),
            vec!["Simon and Garfunkel"]
        );
        assert_eq!(parse_artists(Some("A vs B")), vec!["A", "B"]);
        assert_eq!(parse_artists(Some("")), vec![UNKNOWN_ARTIST]);
        assert_eq!(parse_artists(Some("Unknown Artist")), vec![UNKNOWN_ARTIST]);
    }

    #[test]
    fn album_identity_separates_same_name_different_artist() {
        let a = album_identity_key(Some("同名专辑"), Some("周杰伦"), None).unwrap();
        let b = album_identity_key(Some("同名专辑"), Some("林俊杰"), None).unwrap();
        assert_ne!(a, b);
    }

    #[test]
    fn album_identity_prefers_explicit_album_artist_and_primary_artist() {
        let a = album_identity_key(Some("合作专辑"), Some("Artist A"), Some("专辑主歌手")).unwrap();
        let b = album_identity_key(Some("合作专辑"), Some("Artist B"), Some("专辑主歌手")).unwrap();
        assert_eq!(a, b);

        let solo = album_identity_key(Some("同名专辑"), Some("周杰伦"), None).unwrap();
        let feat = album_identity_key(Some("同名专辑"), Some("周杰伦 feat. 费玉清"), None).unwrap();
        assert_eq!(solo, feat);

        let slash = album_identity_key(Some("同名专辑"), Some("周杰伦/费玉清"), None).unwrap();
        assert_eq!(solo, slash);

        let reversed = album_identity_key(Some("同名专辑"), Some("费玉清 & 周杰伦"), None).unwrap();
        assert_ne!(solo, reversed);
    }

    #[test]
    fn album_identity_normalizes_album_name_like_frontend() {
        let plain = album_identity_key(Some("哎呦不错哦"), Some("周杰伦"), None).unwrap();
        let variant =
            album_identity_key(Some("哎呦不错哦 [台湾首版]"), Some("周杰伦"), None).unwrap();
        assert_eq!(plain, variant);

        let fullwidth = album_identity_key(Some("哎呦，不错哦"), Some("Artist"), None).unwrap();
        let tightened = album_identity_key(Some("哎呦,不错哦"), Some("Artist"), None).unwrap();
        assert_eq!(fullwidth, tightened);
    }

    #[test]
    fn album_identity_rejects_empty_album() {
        assert_eq!(album_identity_key(Some(""), Some("Artist"), None), None);
        assert_eq!(album_identity_key(Some("   "), Some("Artist"), None), None);
        assert_eq!(album_identity_key(None, Some("Artist"), None), None);
    }
}
