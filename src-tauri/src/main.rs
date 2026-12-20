// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app_log;
mod commands;
mod constants;
mod converter;
mod cover_store;
mod database;
mod dsd_decoder;
#[cfg(target_os = "macos")]
mod hover_probe;
mod lyrics;
mod metadata;
mod path_validator;
mod paths;
mod player;
mod scanner;
mod thumbnail;
mod window_health;

use tauri::Manager;
use tracing::{error, info, warn};

#[cfg(target_os = "macos")]
fn set_dark_window_appearance(window: &tauri::WebviewWindow) {
    use objc2::class;
    use objc2::msg_send;
    use objc2_foundation::ns_string;

    let ns_window = match window.ns_window() {
        Ok(w) => w as *mut objc2::runtime::AnyObject,
        Err(e) => {
            error!("Failed to get NSWindow for dark appearance: {}", e);
            return;
        }
    };
    unsafe {
        let appearance: *mut objc2::runtime::AnyObject = msg_send![
            class!(NSAppearance),
            appearanceNamed: ns_string!("NSAppearanceNameDarkAqua")
        ];
        if !appearance.is_null() {
            let _: () = msg_send![ns_window, setAppearance: appearance];
            info!("Set macOS window to dark appearance");
        }
    }
}

fn main() {
    // 故障排查：在 tracing 初始化前先打开持久化日志文件并安装 panic hook，
    // 这样即使启动早期崩溃也能留下日志；tracing 事件会同时写内存缓冲和文件。
    let log_file_path = app_log::init_file_logging();
    app_log::install_panic_hook();

    // 初始化日志：
    // - fmt() 保留控制台输出（开发/排查时看终端）
    // - LogLayer 把事件额外收进内存环形缓冲（设置页「日志」标签）并同步写文件
    let env_filter = tracing_subscriber::EnvFilter::from_default_env()
        .add_directive("jlocal=info".parse().expect("invalid jlocal log directive"))
        .add_directive("tauri=info".parse().expect("invalid tauri log directive"));
    use tracing_subscriber::prelude::*;
    tracing_subscriber::registry()
        .with(env_filter)
        .with(tracing_subscriber::fmt::layer())
        .with(app_log::LogLayer)
        .init();

    info!("Starting JlocalMusic v{}", env!("CARGO_PKG_VERSION"));
    match &log_file_path {
        Some(path) => info!("Persistent log file: {}", path.display()),
        None => warn!("Persistent log file is disabled (failed to initialize)"),
    }

    tauri::Builder::default()
        // 单实例锁必须最先注册：Windows 上再次双击图标时，新进程把启动事件转交
        // 给已运行的实例后立刻退出；回调里把已有主窗口从最小化/后台唤回前台。
        // （此前 Windows 没有该锁，同一时间能开出多个互相独立的窗口。）
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                info!("Second instance detected; focused existing main window");
            } else {
                warn!("Second instance detected but main window was not found");
            }
        }))
        // dialog：select_folder 命令（commands/misc.rs）实际使用。
        // 曾还注册 shell/fs，但 Rust 与前端 JS API 均零调用、capabilities 也未授权。
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_handle = app.handle().clone();

            // 初始化数据库
            let db = tauri::async_runtime::block_on(async {
                match database::init(&app_handle).await {
                    Ok(db) => Ok(db),
                    Err(e) => {
                        tracing::error!("Failed to initialize database: {}", e);
                        Err(e)
                    }
                }
            })?;

            // 初始化播放器
            let player = player::init(app_handle.clone()).map_err(|e| {
                tracing::error!("Failed to initialize player: {}", e);
                e
            })?;

            // 管理状态
            app.manage(db.clone());
            app.manage(player);

            // macOS 原生标题栏深色外观 + 窗口缩放状态自检
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window("main") {
                set_dark_window_appearance(&window);
                window_health::repair_on_startup(&window);
            }

            // 未聚焦窗口的 hover 探测：WKWebView 在非 key window 时不派发
            // mousemove，这里把光标位置推给前端合成 hover（详见 hover_probe.rs）
            #[cfg(target_os = "macos")]
            hover_probe::spawn(app.handle().clone());

            // 后台迁移历史 base64 封面到文件缓存（分批、可中断续跑）。
            // 不阻塞启动；旧数据在迁移完成前仍可按 base64 正常读取。
            {
                let db_for_covers = db.clone();
                tauri::async_runtime::spawn(async move {
                    cover_store::migrate_legacy_covers(&db_for_covers).await;
                });
            }

            // 自动扫描默认音乐文件夹
            tauri::async_runtime::spawn(async move {
                // 音乐文件夹唯一真源：DB 设置 `music_folder`，缺失时回退默认目录并写回 DB
                let music_folder: String =
                    match crate::paths::resolve_music_folder(&app_handle, &db).await {
                        Ok(folder) => folder.to_string_lossy().to_string(),
                        Err(e) => {
                            error!("Failed to resolve music folder: {}", e);
                            return;
                        }
                    };

                if music_folder.is_empty() {
                    info!("No music folder configured");
                    return;
                }

                if std::path::Path::new(&music_folder).exists() {
                    info!("Auto-scanning music folder");

                    // 与设置页的「重新扫描」共用同一份实现（清理 → 扫描 → 落库 →
                    // 回收缩略图 → 广播 scan_complete），避免两条路径再次分叉。
                    match scanner::scan_and_persist(
                        &db,
                        &music_folder,
                        scanner::CleanupScope::Global,
                        &app_handle,
                    )
                    .await
                    {
                        Ok(summary) => info!(
                            "Scan completed. Normal: {}, Encrypted: {}, Skipped: {}, Saved: {}, SaveFailed: {}",
                            summary.normal,
                            summary.encrypted,
                            summary.skipped,
                            summary.saved,
                            summary.save_failed
                        ),
                        Err(e) => error!("Failed to scan default music folder: {}", e),
                    }
                } else {
                    warn!("Music folder does not exist");
                }
            });

            info!("Application initialized successfully");

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // 歌曲相关
            commands::get_songs,
            commands::get_last_played_song,
            commands::get_song_cover,
            commands::get_song_cover_large,
            commands::get_song_cover_xlarge,
            commands::get_song_covers_batch,
            commands::get_liked_paths,
            commands::get_liked_songs,
            commands::toggle_like,
            commands::clear_liked_songs,
            commands::scan_folder,
            // 播放控制
            commands::play_song,
            commands::pause_song,
            commands::resume_song,
            commands::stop_song,
            commands::seek_song,
            commands::set_volume,
            // 隐藏歌曲管理
            commands::hide_song,
            commands::unhide_song,
            commands::get_hidden_paths,
            commands::hide_songs_batch,
            commands::unhide_songs_batch,
            commands::clear_hidden_songs,
            // 设置管理
            commands::set_setting,
            // 格式工具（外部 um / ffmpeg）
            commands::get_converter_status,
            commands::convert_encrypted_songs,
            commands::convert_unsupported_songs,
            commands::select_executable,
            // 日志管理
            commands::get_logs,
            commands::clear_logs,
            commands::get_logs_as_text,
            commands::log_frontend,
            commands::get_log_file_path,
            commands::export_diagnostics,
            // 播放历史
            commands::add_play_history,
            commands::get_play_history,
            commands::get_play_counts,
            commands::clear_play_history,
            // 歌单
            commands::get_playlists,
            commands::get_playlist_songs,
            commands::create_playlist,
            commands::rename_playlist,
            commands::delete_playlist,
            commands::add_songs_to_playlist,
            commands::remove_song_from_playlist,
            commands::remove_songs_from_playlist,
            // 歌词
            commands::get_lyrics,
            // 文件夹选择
            commands::select_folder,
            // 符号链接管理
            commands::get_primary_music_folder,
            commands::add_secondary_folder,
            commands::remove_secondary_folder,
            commands::get_secondary_folders,
            // 窗口状态自检（修复 macOS resizeIncrements 损坏导致的无法缩放）
            window_health::ensure_window_resizable_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
