//! 手动性能基准（#256）：扫描 / 增量刷新 / 文件夹导入。
//!
//! 不参与默认 `cargo test`；由 `perf/bin/scan-bench.sh` 生成合成曲库后手动运行：
//! `JLOCAL_BENCH_LIBRARY=<dir> cargo test --bin jlocal scan_bench_quick_or_full -- --ignored --nocapture`
//!
//! 输出一行 `BENCH_JSON:{...}`，由外部脚本解析并写入 `perf/results/`。

use super::{refresh_song_metadata, scan_and_persist, CleanupScope, ScanEmitter, ScanSummary};
use crate::database::Database;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone)]
struct NoopEmitter;

impl ScanEmitter for NoopEmitter {
    fn emit_progress(&self, _payload: serde_json::Value) {}
    fn emit_scan_complete(&self, _summary: ScanSummary) {}
    fn emit_scan_error(&self, _message: String) {}
}

#[derive(Clone)]
struct CancelOnWalkDoneEmitter {
    requested_at: Arc<Mutex<Option<Instant>>>,
}

impl ScanEmitter for CancelOnWalkDoneEmitter {
    fn emit_progress(&self, payload: serde_json::Value) {
        if payload.get("phase").and_then(Value::as_str) == Some("walking_done") {
            if let Ok(mut slot) = self.requested_at.lock() {
                if slot.is_none() {
                    *slot = Some(Instant::now());
                }
            }
            crate::scanner::request_cancel();
        }
    }

    fn emit_scan_complete(&self, _summary: ScanSummary) {}
    fn emit_scan_error(&self, _message: String) {}
}

fn env_usize(name: &str, default: usize) -> usize {
    std::env::var(name)
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(default)
}

fn elapsed_ms(duration: Duration) -> f64 {
    (duration.as_secs_f64() * 1000.0 * 100.0).round() / 100.0
}

fn summary_json(summary: ScanSummary) -> Value {
    serde_json::to_value(summary).unwrap_or(Value::Null)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "manual performance benchmark (#256); run via perf/bin/scan-bench.sh"]
async fn scan_bench_quick_or_full() {
    let library = std::env::var("JLOCAL_BENCH_LIBRARY")
        .expect("JLOCAL_BENCH_LIBRARY is required (run via perf/bin/scan-bench.sh)");
    let library_path = Path::new(&library);
    assert!(
        library_path.is_dir(),
        "JLOCAL_BENCH_LIBRARY is not a directory: {library}"
    );

    let temp = tempfile::tempdir().expect("create temp bench dir");
    let db_path = temp.path().join("bench.db");
    let db = Database::new_test(&db_path)
        .await
        .expect("create temp database");
    db.set_setting("music_folder", &library)
        .await
        .expect("set music_folder");

    let quick = std::env::var("JLOCAL_BENCH_QUICK").as_deref() == Ok("1");
    let refresh_limit = env_usize(
        "JLOCAL_BENCH_REFRESH_LIMIT",
        if quick { 50 } else { usize::MAX },
    );

    let mut report = Map::new();
    report.insert("library".into(), json!(library));
    report.insert("quick".into(), json!(quick));
    report.insert(
        "cacheIsolation".into(),
        json!(std::env::var("JLOCAL_DATA_DIR").ok()),
    );

    // 1. 冷扫描：空库 → 遍历 + 提取元数据 + 落库
    let start = Instant::now();
    let cold = scan_and_persist(&db, &library, CleanupScope::Global, &NoopEmitter)
        .await
        .expect("cold scan failed");
    report.insert(
        "coldScan".into(),
        json!({ "ms": elapsed_ms(start.elapsed()), "summary": summary_json(cold) }),
    );

    // 2. 热扫描（增量）：mtime + size 未变，应全部跳过元数据提取
    let start = Instant::now();
    let warm = scan_and_persist(&db, &library, CleanupScope::Global, &NoopEmitter)
        .await
        .expect("warm scan failed");
    report.insert(
        "warmScan".into(),
        json!({ "ms": elapsed_ms(start.elapsed()), "summary": summary_json(warm) }),
    );

    // 记录冷扫描后实际入库的格式分布与封面数，避免夹具变化后报告只有耗时/总数，
    // 无法确认多格式与内嵌封面路径是否真的被覆盖。
    let songs = db.get_songs().await.expect("read songs");
    let mut format_counts: BTreeMap<String, usize> = BTreeMap::new();
    for song in &songs {
        let extension = Path::new(&song.path)
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_else(|| "unknown".to_string());
        *format_counts.entry(extension).or_default() += 1;
    }
    let song_paths: Vec<String> = songs.iter().map(|song| song.path.clone()).collect();
    let mut cover_count = 0usize;
    for chunk in song_paths.chunks(100) {
        let covers = db
            .get_song_covers_batch(chunk)
            .await
            .expect("read song covers");
        cover_count += covers.values().filter(|cover| cover.is_some()).count();
    }
    report.insert(
        "scannedLibrary".into(),
        json!({
            "songs": songs.len(),
            "covers": cover_count,
            "formats": format_counts,
        }),
    );

    // 3. 刷新：对前 N 首强制重新提取元数据（不做 mtime 跳过）
    let refresh_count = refresh_limit.min(songs.len());
    let refresh_paths: Vec<String> = songs
        .iter()
        .take(refresh_count)
        .map(|song| song.path.clone())
        .collect();
    let start = Instant::now();
    let refresh = refresh_song_metadata(&db, &refresh_paths)
        .await
        .expect("refresh failed");
    report.insert(
        "refreshSubset".into(),
        json!({
            "ms": elapsed_ms(start.elapsed()),
            "subsetSize": refresh_count,
            "summary": serde_json::to_value(refresh).unwrap_or(Value::Null),
        }),
    );

    // 4. 文件夹导入：通过副文件夹符号链接纳入外部目录后重新扫描（可选）
    if let Ok(import_dir) = std::env::var("JLOCAL_BENCH_IMPORT_DIR") {
        let import_path = Path::new(&import_dir);
        if import_path.is_dir() {
            let start = Instant::now();
            match crate::commands::misc::create_secondary_folder_link(library_path, import_path) {
                Ok(link_path) => {
                    crate::path_validator::invalidate_secondary_targets_cache();
                    match scan_and_persist(&db, &library, CleanupScope::Global, &NoopEmitter).await
                    {
                        Ok(summary) => {
                            report.insert(
                                "importFolder".into(),
                                json!({
                                    "ms": elapsed_ms(start.elapsed()),
                                    "link": link_path,
                                    "summary": summary_json(summary),
                                }),
                            );
                        }
                        Err(error) => {
                            report.insert(
                                "importFolder".into(),
                                json!({
                                    "ms": elapsed_ms(start.elapsed()),
                                    "link": link_path,
                                    "error": error.to_string(),
                                }),
                            );
                        }
                    }
                }
                Err(error) => {
                    report.insert(
                        "importFolder".into(),
                        json!({ "ms": elapsed_ms(start.elapsed()), "error": error }),
                    );
                }
            }
        }
    }

    // 5. 断链/拔盘保护：根目录不存在时必须先报错，不能清理库中记录
    let before = db.get_all_song_paths().await.expect("read paths").len();
    let missing_root = library_path.join("__jlocal_missing_mount__");
    let start = Instant::now();
    let missing_result = scan_and_persist(
        &db,
        &missing_root.to_string_lossy(),
        CleanupScope::Global,
        &NoopEmitter,
    )
    .await;
    let after = db.get_all_song_paths().await.expect("read paths").len();
    report.insert(
        "missingRoot".into(),
        json!({
            "ms": elapsed_ms(start.elapsed()),
            "errored": missing_result.is_err(),
            "error": missing_result.as_ref().err().map(ToString::to_string),
            "songsBefore": before,
            "songsAfter": after,
            "songsPreserved": missing_result.is_err() && before == after,
        }),
    );

    // 6. 取消延迟：在 walking_done 时注入取消，记录从取消请求到返回的耗时
    let cancel_state = Arc::new(Mutex::new(None));
    let cancel_emitter = CancelOnWalkDoneEmitter {
        requested_at: cancel_state.clone(),
    };
    let start = Instant::now();
    let cancel_result =
        scan_and_persist(&db, &library, CleanupScope::Global, &cancel_emitter).await;
    let total_ms = elapsed_ms(start.elapsed());
    let requested_at = cancel_state.lock().ok().and_then(|slot| *slot);
    let cancel_latency_ms = requested_at.map(|instant| elapsed_ms(instant.elapsed()));
    report.insert(
        "cancelDuringWalk".into(),
        json!({
            "totalMs": total_ms,
            "cancelLatencyMs": cancel_latency_ms,
            "cancelled": cancel_result.is_err(),
            "error": cancel_result.as_ref().err().map(ToString::to_string),
        }),
    );

    println!(
        "BENCH_JSON:{}",
        serde_json::to_string(&Value::Object(report)).expect("serialize report")
    );
}
