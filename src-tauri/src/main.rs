// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adts_scan;
mod aiff_scan;
mod album_identity;
mod app_log;
mod artist_avatar;
mod audio_decoder;
#[cfg(not(feature = "aura-beta"))]
mod autostart;
mod branding;
mod commands;
mod constants;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod converter;
mod cover_cache_dir;
mod cover_store;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod data_protection;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod database;
mod dsd_decoder;
#[cfg(feature = "pro-formats")]
mod ffmpeg_decoder;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod folder_watch;
mod format_switches;
#[cfg(target_os = "macos")]
mod hover_probe;
#[cfg(not(feature = "aura-beta"))]
mod library_backup;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod library_data;
mod lyrics;
#[cfg(target_os = "macos")]
mod macos_dock;
mod media_controls;
mod metadata;
mod mp3_scan;
mod mp4_edit;
#[cfg(not(feature = "aura-beta"))]
mod native_glass;
#[cfg(not(feature = "aura-beta"))]
mod native_material;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod native_mini;
mod ogg_opus;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod path_validator;
mod paths;
mod player;
mod replay_gain;
mod scanner;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod secondary_folders;
mod startup_isolation;
mod startup_scan;
#[cfg(test)]
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod test_support;
mod text_decode;
mod thumbnail;
#[cfg_attr(feature = "aura-beta", allow(dead_code))]
mod tray;
mod wav_rf64;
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

/// 启动首屏模式：macOS 普通版与 Pro 版每次冷启动都先进入 Mini；
/// Windows 由独立的 startup-mini.html 启动入口接管，不经过这里自动切 Mini。
/// Aura 独立入口始终从 Mini 启动，不使用该主界面启动模式查询。
#[cfg(not(feature = "aura-beta"))]
#[tauri::command]
fn get_startup_interface_mode() -> &'static str {
    if cfg!(target_os = "macos") {
        "mini"
    } else {
        "main"
    }
}

fn on_second_instance(app: &tauri::AppHandle, args: Vec<String>, cwd: String) {
    crate::tray::show_interface(app);
    commands::handle_open_args(app, args, Some(std::path::Path::new(&cwd)));
    info!("Second instance detected; focused existing interface");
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

    info!(
        "Starting {} v{}",
        crate::branding::APP_DISPLAY_NAME,
        env!("CARGO_PKG_VERSION")
    );
    #[cfg(feature = "aura-beta")]
    info!("Aura 开发号: {}", crate::branding::AURA_DEV_VERSION);
    match &log_file_path {
        Some(path) => info!("Persistent log file: {}", path.display()),
        None => warn!("Persistent log file is disabled (failed to initialize)"),
    }

    // Windows 开发/测试构建：与正式安装版隔离 WebView2 数据目录（避免共用 EBWebView
    // 导致 0x800700AA 启动 panic）和单实例锁；正式版保持原行为。
    let startup_channel = startup_isolation::StartupChannel::detect();
    let mut startup_context = tauri::generate_context!();
    let isolated_local_data_dir =
        startup_isolation::apply_startup_context(&mut startup_context, startup_channel);
    if let Some(dir) = &isolated_local_data_dir {
        info!(
            "Startup isolation enabled: channel={} ({:?}), webview data dir={}",
            startup_channel.label(),
            startup_channel,
            dir.display()
        );
    } else if startup_channel.is_isolated() {
        #[cfg(target_os = "windows")]
        warn!(
            "Startup channel is {} ({:?}) but isolated WebView data dir could not be resolved",
            startup_channel.label(),
            startup_channel
        );
    }

    // Windows 正式版启动前，先释放修复前旧开发/测试构建占用的正式目录和单实例锁。
    // 新版开发/测试构建已使用独立命名空间，不会被这里清理，可与正式版同时运行。
    #[cfg(target_os = "windows")]
    if !startup_channel.is_isolated() {
        startup_isolation::cleanup_legacy_instances_for_official_startup(
            &startup_context.config().identifier,
        );
    }

    // setup 闭包需要这些诊断信息；主流程在 `.build()` 失败分支里还会再用到。
    #[cfg(target_os = "windows")]
    let setup_isolated_local_data_dir = isolated_local_data_dir.clone();
    #[cfg(target_os = "windows")]
    let setup_log_file_path = log_file_path.clone();

    let builder = tauri::Builder::default();
    // 单实例锁必须最先注册：Windows 上再次双击图标时，新进程把启动事件转交
    // 给已运行的实例后立刻退出；回调里按当前界面模式把 Mini / 主窗口唤回前台。
    // 非正式版使用独立锁命名空间，允许与正式安装版同时启动。
    #[cfg(target_os = "windows")]
    let builder = if startup_channel.is_isolated() {
        builder.plugin(startup_isolation::isolated_single_instance_plugin(
            startup_channel,
            on_second_instance,
        ))
    } else {
        builder.plugin(tauri_plugin_single_instance::init(on_second_instance))
    };
    #[cfg(not(target_os = "windows"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(on_second_instance));
    let builder = builder
        // 关闭到托盘：仅当用户在设置里开启 close_to_tray 时拦截主窗口关闭
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                let app = window.app_handle();
                if let Some(state) = app.try_state::<tray::TrayState>() {
                    if state.close_to_tray() {
                        api.prevent_close();
                        let _ = window.hide();
                        return;
                    }
                }
                // Windows mini 右键菜单的隐藏常驻弹窗也要一并关闭，避免主窗口关闭后进程被它留在后台
                if let Some(popup) = app.get_webview_window("mini-popup") {
                    let _ = popup.close();
                }
            }
        })
        // dialog：select_folder 命令（commands/misc.rs）实际使用。
        // 曾还注册 shell/fs，但 Rust 与前端 JS API 均零调用、capabilities 也未授权。
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            let app_handle = app.handle().clone();

            // Windows：主窗口配置为 create=false，由这里显式创建，以便把 WebView2
            // 初始化失败（例如数据目录被占用 0x800700AA）转成日志 + 可读对话框，
            // 而不是在 Tauri 的 Ready 回调里 panic。
            #[cfg(target_os = "windows")]
            {
                let main_window_config = app
                    .config()
                    .app
                    .windows
                    .iter()
                    .find(|window| window.label == "main")
                    .cloned();
                let Some(window_config) = main_window_config else {
                    startup_isolation::report_startup_failure_and_exit(
                        "未找到主窗口配置（label = main）",
                        startup_channel,
                        setup_isolated_local_data_dir.as_deref(),
                        setup_log_file_path.as_deref(),
                    );
                };
                let created = tauri::WebviewWindowBuilder::from_config(&app_handle, &window_config)
                    .and_then(|window_builder| window_builder.build());
                if let Err(error) = created {
                    app_handle.cleanup_before_exit();
                    startup_isolation::report_startup_failure_and_exit(
                        &error.to_string(),
                        startup_channel,
                        setup_isolated_local_data_dir.as_deref(),
                        setup_log_file_path.as_deref(),
                    );
                }
                info!("Windows main window created in setup hook");
            }

            // 窗口标题按编译版本设置：Pro 配置不再覆盖 app.windows，否则会替换掉
            // Windows 平台配置中的 create=false 与 startup-mini.html 启动入口。
            // 开发/测试构建标题追加“测试版 · worktree”，避免与正式安装版及其他分支混淆。
            if let Some(window) = app_handle.get_webview_window("main") {
                let window_title = crate::branding::window_title(startup_channel);
                if let Err(error) = window.set_title(&window_title) {
                    warn!("Failed to set main window title: {error}");
                }
            }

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

            // 读取持久化的播放 / 系统 / 监听设置
            let (
                saved_output_device,
                gapless_enabled,
                replay_gain_mode,
                watcher_enabled,
            ) = tauri::async_runtime::block_on(async {
                let output_device = db
                    .get_setting("output_device")
                    .await
                    .ok()
                    .flatten()
                    .filter(|v| !v.trim().is_empty());
                let gapless = match db.get_setting("gapless").await {
                    Ok(Some(value)) => value != "false" && value != "0",
                    _ => true,
                };
                let gain_mode = match db.get_setting("replay_gain_mode").await {
                    Ok(Some(value)) => replay_gain::ReplayGainMode::parse(&value),
                    _ => replay_gain::ReplayGainMode::Off,
                };
                let watcher = folder_watch::load_initial_enabled(&db).await;
                (output_device, gapless, gain_mode, watcher)
            });

            // 读取 Pro 扩展格式开关；必须在启动扫描与播放器创建之前生效。
            let saved_format_switches = tauri::async_runtime::block_on(async {
                db.get_setting(format_switches::PRO_FORMAT_SWITCHES_SETTING_KEY)
                    .await
                    .ok()
                    .flatten()
            });
            format_switches::load_from_setting(saved_format_switches.as_deref());

            #[cfg(feature = "pro-formats")]
            {
                let configured_ffmpeg = tauri::async_runtime::block_on(async {
                    db.get_setting("ffmpeg_path").await.ok().flatten()
                });
                ffmpeg_decoder::set_configured_ffmpeg_path(configured_ffmpeg);
            }

            // 初始化播放器（保存的输出设备不可用时回退系统默认，不阻塞启动）
            let player = player::init(app_handle.clone(), saved_output_device, db.clone()).map_err(|e| {
                tracing::error!("Failed to initialize player: {}", e);
                e
            })?;
            if let Err(e) = tauri::async_runtime::block_on(
                player.set_playback_options(gapless_enabled, replay_gain_mode),
            ) {
                warn!("Failed to apply saved playback options: {e}");
            }

            #[cfg(feature = "pro-formats")]
            {
                let saved_automix = tauri::async_runtime::block_on(async {
                    db.get_setting("automix_mode").await.ok().flatten()
                })
                .unwrap_or_else(|| "off".to_string());
                if let Err(e) = tauri::async_runtime::block_on(
                    player.set_automix_mode(player::AutoMixMode::parse(&saved_automix)),
                ) {
                    warn!("Failed to apply saved AutoMix mode: {e}");
                }
            }

            let close_to_tray = commands::load_close_to_tray(&db);
            let watcher_state = folder_watch::FolderWatcherState::new(watcher_enabled);
            let startup_watcher_state = watcher_state.clone();

            // 管理状态
            app.manage(db.clone());
            app.manage(player);
            app.manage(tray::TrayState::new(close_to_tray));
            app.manage(watcher_state.clone());
            app.manage(commands::PendingOpenFiles::default());
            let startup_scan_gate = startup_scan::StartupScanGate::new();
            app.manage(startup_scan_gate.clone());

            // 托盘 + 系统媒体控制（失败只记录日志，不影响主流程）
            if let Err(e) = tray::setup(&app_handle) {
                warn!("Failed to setup system tray: {e}");
            }
            media_controls::init(&app_handle);

            // macOS Dock 右键菜单追加「显示界面」，并配合 Reopen 事件按当前界面模式唤回
            #[cfg(target_os = "macos")]
            if !macos_dock::install(&app_handle) {
                warn!("Failed to install macOS dock menu item");
            }

            // macOS 原生 SwiftUI Mini 模块（编译/加载失败时前端自动回退 React Mini；Aura 在 init 内部按 feature 跳过）
            native_mini::init(&app_handle);

            // 可选文件夹监听（低频轮询，仅在设置开启时工作）
            folder_watch::spawn(app_handle.clone(), db.clone(), watcher_state);

            // 文件关联：处理冷启动时命令行传入的音频文件
            let startup_args: Vec<String> = std::env::args().skip(1).collect();
            commands::handle_open_args(&app_handle, startup_args, None);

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

            // 启动即 Mini 的窗口由前端在完成定位后 show；这里加一个兜底：
            // 若前端异常导致 5 秒内仍未显示，强制显示窗口，避免应用不可见。
            #[cfg(any(target_os = "windows", target_os = "macos"))]
            {
                let startup_show_handle = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    if let Some(window) = startup_show_handle.get_webview_window("main") {
                        if matches!(window.is_visible(), Ok(false)) {
                            // macOS 启动后可能已进入原生 Mini：此时主窗口必须保持隐藏，
                            // 只有前端仍停留在主界面模式时才按异常兜底显示主窗口。
                            #[cfg(target_os = "macos")]
                            if !crate::tray::is_main_interface_mode() {
                                return;
                            }
                            warn!("Startup mini window still hidden after timeout; showing as fallback");
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });
            }

            // 自动扫描默认音乐文件夹
            let startup_scan_gate = startup_scan_gate.clone();
            tauri::async_runtime::spawn(async move {
                // Windows 启动即 Mini：先放行 Mini 首屏（封面等单条请求），
                // 等进入完整主界面后再由前端触发启动扫描；最长兜底 20 秒。
                #[cfg(target_os = "windows")]
                {
                    info!("Startup scan deferred until main interface (Windows startup-mini)");
                    startup_scan_gate
                        .wait(std::time::Duration::from_secs(20))
                        .await;
                    info!("Startup scan gate released");
                }
                #[cfg(not(target_os = "windows"))]
                let _ = &startup_scan_gate;

                let mut scan_succeeded = false;
                // 音乐文件夹唯一真源：DB 设置 `music_folder`，缺失时回退默认目录并写回 DB
                let music_folder: Option<String> =
                    match crate::paths::resolve_music_folder(&app_handle, &db).await {
                        Ok(folder) => Some(folder.to_string_lossy().to_string()),
                        Err(e) => {
                            error!("Failed to resolve music folder: {}", e);
                            None
                        }
                    };

                match music_folder.as_deref() {
                    Some(folder) if !folder.is_empty() => {
                        if std::path::Path::new(folder).exists() {
                            info!("Auto-scanning music folder");

                            // 与设置页的「重新扫描」共用同一份实现（清理 → 扫描 → 落库 →
                            // 回收缩略图 → 广播 scan_complete），避免两条路径再次分叉。
                            match scanner::scan_and_persist(
                                &db,
                                folder,
                                scanner::CleanupScope::Global,
                                &app_handle,
                            )
                            .await
                            {
                                Ok(summary) => {
                                    info!(
                                        "Scan completed. Normal: {}, Encrypted: {}, Skipped: {}, Saved: {}, SaveFailed: {}",
                                        summary.normal,
                                        summary.encrypted,
                                        summary.skipped,
                                        summary.saved,
                                        summary.save_failed
                                    );
                                    scan_succeeded = true;
                                }
                                Err(e) => error!("Failed to scan default music folder: {}", e),
                            }
                        } else {
                            warn!("Music folder does not exist");
                        }
                    }
                    Some(_) => info!("No music folder configured"),
                    None => {}
                }

                // 无论成功、跳过还是失败都必须通知 watcher：只有成功才允许直接建立
                // baseline；未成功时 watcher 首轮可达会补扫，避免卷挂载恢复后漏扫。
                startup_watcher_state.mark_startup_scan_completed(scan_succeeded);
            });

            info!("Application initialized successfully");

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // 启动首屏模式（macOS 冷启动先进入 Mini；Aura 独立入口不使用）
            #[cfg(not(feature = "aura-beta"))]
            get_startup_interface_mode,
            // 歌曲相关
            commands::get_songs,
            commands::get_last_played_song,
            commands::get_song_cover,
            commands::get_song_cover_at_size,
            commands::get_song_cover_large,
            commands::get_song_cover_rail,
            commands::get_song_cover_xlarge,
            commands::get_song_covers_batch,
            commands::get_song_covers_batch_at_size,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_cover_cache_stats,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_artist_avatar,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_artist_covers,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_artist_cover,
            commands::get_liked_paths,
            commands::get_liked_songs,
            commands::toggle_like,
            #[cfg(not(feature = "aura-beta"))]
            commands::clear_liked_songs,
            commands::scan_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::refresh_songs_metadata,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_audio_format_capabilities,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_pro_format_switches,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_pro_format_switch,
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
            #[cfg(not(feature = "aura-beta"))]
            commands::hide_songs_batch,
            #[cfg(not(feature = "aura-beta"))]
            commands::unhide_songs_batch,
            #[cfg(not(feature = "aura-beta"))]
            commands::clear_hidden_songs,
            // 设置管理
            commands::set_setting,
            // 格式工具（外部 um / ffmpeg）
            #[cfg(not(feature = "aura-beta"))]
            commands::get_converter_status,
            #[cfg(not(feature = "aura-beta"))]
            commands::convert_encrypted_songs,
            #[cfg(not(feature = "aura-beta"))]
            commands::convert_unsupported_songs,
            #[cfg(not(feature = "aura-beta"))]
            commands::select_executable,
            // 日志管理（Aura 只上报前端日志，不提供日志查看/导出/诊断页）
            #[cfg(not(feature = "aura-beta"))]
            commands::get_logs,
            #[cfg(not(feature = "aura-beta"))]
            commands::clear_logs,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_logs_as_text,
            commands::log_frontend,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_log_file_path,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_persistent_logs,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_diagnostics_report,
            // 播放历史
            commands::add_play_history,
            commands::get_play_history,
            commands::get_play_counts,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_play_last_played,
            commands::cancel_scan,
            #[cfg(not(feature = "aura-beta"))]
            commands::clear_play_history,
            // 歌单
            commands::get_playlists,
            commands::get_playlist_songs,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_playlist_song_paths,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_playlists_for_song,
            commands::create_playlist,
            #[cfg(not(feature = "aura-beta"))]
            commands::rename_playlist,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_playlist_cover,
            #[cfg(not(feature = "aura-beta"))]
            commands::delete_playlist,
            commands::add_songs_to_playlist,
            #[cfg(not(feature = "aura-beta"))]
            commands::remove_song_from_playlist,
            #[cfg(not(feature = "aura-beta"))]
            commands::remove_songs_from_playlist,
            #[cfg(not(feature = "aura-beta"))]
            commands::reorder_playlist_songs,
            #[cfg(not(feature = "aura-beta"))]
            commands::reorder_playlists,
            #[cfg(not(feature = "aura-beta"))]
            commands::duplicate_playlist,
            #[cfg(not(feature = "aura-beta"))]
            commands::export_playlist_m3u,
            #[cfg(not(feature = "aura-beta"))]
            commands::import_playlist_m3u,
            // 歌曲文件工具（访达定位 / 属性 / 拖入导入）
            #[cfg(not(feature = "aura-beta"))]
            commands::get_song_file_info,
            #[cfg(not(feature = "aura-beta"))]
            commands::reveal_song_in_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::import_dropped_paths,
            // 歌词
            commands::get_lyrics,
            commands::set_lyric_offset,
            commands::sync_lyric_offsets,
            // 文件夹选择
            commands::select_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::select_folders,
            // 符号链接管理
            commands::get_primary_music_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::add_secondary_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::remove_secondary_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_secondary_folders,
            // 外部文件关联播放
            commands::play_external_file,
            commands::take_pending_open_files,
            // 曲库工具（备份/恢复、缺失歌曲重定位、文件夹监听）
            #[cfg(not(feature = "aura-beta"))]
            commands::get_data_protection_status,
            #[cfg(not(feature = "aura-beta"))]
            commands::backup_database_now,
            #[cfg(not(feature = "aura-beta"))]
            commands::open_data_backup_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::export_library_backup,
            #[cfg(not(feature = "aura-beta"))]
            commands::import_library_backup,
            #[cfg(not(feature = "aura-beta"))]
            commands::pick_library_backup_file,
            #[cfg(not(feature = "aura-beta"))]
            commands::restore_library_backup_from_file,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_missing_songs,
            #[cfg(not(feature = "aura-beta"))]
            commands::pick_relocation_folder,
            #[cfg(not(feature = "aura-beta"))]
            commands::relocate_missing_songs,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_folder_watch_enabled,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_folder_watch_enabled,
            // 播放选项（Gapless / ReplayGain / 输出设备）
            commands::get_playback_settings,
            commands::set_playback_options,
            #[cfg(feature = "pro-formats")]
            commands::set_automix_mode,
            #[cfg(feature = "pro-formats")]
            commands::set_producer_mode,
            #[cfg(feature = "pro-formats")]
            commands::pick_producer_next_track,
            #[cfg(feature = "pro-formats")]
            commands::start_automix_prewarm,
            #[cfg(feature = "pro-formats")]
            commands::cancel_automix_prewarm,
            #[cfg(feature = "pro-formats")]
            commands::get_automix_prewarm_status,
            #[cfg(not(feature = "aura-beta"))]
            commands::list_output_devices,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_output_device,
            commands::prepare_next_song,
            // 系统媒体控制 / 托盘 / 自启
            commands::update_media_controls,
            commands::clear_media_controls,
            commands::set_now_playing_title,
            #[cfg(not(feature = "aura-beta"))]
            commands::get_system_settings,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_close_to_tray,
            #[cfg(not(feature = "aura-beta"))]
            commands::set_autostart,
            commands::trigger_startup_scan,
            // 窗口状态自检（修复 macOS resizeIncrements 损坏导致的无法缩放）
            window_health::ensure_window_resizable_state,
            // 进入 mini 前退出全屏 / 最大化，等待窗口 frame 稳定（macOS / Windows 通用）
            window_health::prepare_mini_window,
            // Windows mini 透明表面切换（去系统外框/圆角，退出恢复；非 Windows 空操作）
            window_health::set_windows_mini_surface,
            // mini 期间检测系统全屏 / 最大化，命中后前端自动切回正常模式
            window_health::is_window_fullscreen_or_maximized,
            // 主界面顶栏双击最大化 / 还原（macOS 无动画快速切换）
            window_health::toggle_main_window_maximized_fast,
            // macOS 窗口拖动（绕过异步 IPC 丢失 currentEvent 的 tao 路径）
            #[cfg(target_os = "macos")]
            window_health::start_mac_window_drag,
            // macOS 原生材质 / 玻璃覆盖层（标准版与 Pro 主界面使用，Aura 不挂载对应同步组件）
            #[cfg(not(feature = "aura-beta"))]
            native_material::set_native_material,
            #[cfg(not(feature = "aura-beta"))]
            native_glass::native_glass_update,
            #[cfg(not(feature = "aura-beta"))]
            native_glass::native_glass_hide,
            // macOS SwiftUI 原生 Mini 播放器（标准版与 Pro 使用；Aura 使用自绘 Mini，不调用这些命令）
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_status,
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_show,
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_update,
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_progress,
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_hide,
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_reveal_main,
            #[cfg(not(feature = "aura-beta"))]
            native_mini::native_mini_minimize,
            // 前端同步当前界面模式，供托盘 / Dock「显示界面」按模式恢复
            tray::set_interface_mode,
        ]);
    let app = match builder.build(startup_context) {
        Ok(app) => app,
        Err(startup_error) => {
            startup_isolation::report_startup_failure_and_exit(
                &startup_error.to_string(),
                startup_channel,
                isolated_local_data_dir.as_deref(),
                log_file_path.as_deref(),
            );
        }
    };
    app.run(|app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            // 退出前先淡出/停止音频再结算播放会话，避免音频流被进程退出瞬间截断产生爆音（S9-17）。
            if let Some(player) = app_handle.try_state::<player::AudioPlayer>() {
                tauri::async_runtime::block_on(player.shutdown_for_exit());
            }
        }
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = &event {
            // 点 Dock 图标或系统「显示所有窗口」：按当前界面模式恢复 Mini / 主窗口
            tray::show_interface(app_handle);
        }
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            let paths: Vec<String> = urls
                .into_iter()
                .filter_map(|url| url.to_file_path().ok())
                .map(|path| path.to_string_lossy().to_string())
                .collect();
            commands::handle_open_args(app_handle, paths, None);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}
