//! AutoMix 真实曲库批量评测入口（仅测试构建，不进入安装包）。
//!
//! 用法：
//! `AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_library -- --ignored --nocapture`
//! 列表文件每行一个音频绝对路径；输出以 `EVAL\t` 开头的 TSV，便于长期对比不同版本。

use std::path::Path;
use std::time::Instant;

use rayon::prelude::*;

use super::automix_analysis::{analyze_file, analyze_tail_beat};

#[test]
#[ignore]
fn eval_automix_library() {
    let list_path =
        std::env::var("AUTOMIX_EVAL_LIST").expect("AUTOMIX_EVAL_LIST must point to a track list");
    let list = std::fs::read_to_string(&list_path).expect("track list readable");
    let paths: Vec<String> = list
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToOwned::to_owned)
        .collect();
    let threads = std::env::var("AUTOMIX_EVAL_THREADS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(6)
        .max(1);
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .expect("eval thread pool");
    let rows: Vec<String> =
        pool.install(|| paths.par_iter().map(|path| evaluate_one(path)).collect());
    for row in rows {
        println!("{row}");
    }
}

fn evaluate_one(path: &str) -> String {
    let name = Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string());
    let head_start = Instant::now();
    let head = analyze_file(path);
    let head_ms = head_start.elapsed().as_millis();
    let tail_start = Instant::now();
    let tail = analyze_tail_beat(path);
    let tail_ms = tail_start.elapsed().as_millis();
    match head {
        Ok(head) => {
            let (tail_bpm, tail_confidence, tail_phase) = match tail {
                Ok(Some(grid)) => (
                    format!("{:.2}", grid.bpm),
                    format!("{:.3}", grid.confidence),
                    format!("{:.3}", grid.beat_phase),
                ),
                Ok(None) => ("none".into(), "none".into(), "none".into()),
                Err(error) => (format!("ERR:{error}"), "err".into(), "err".into()),
            };
            format!(
                "EVAL\t{}\t{:.2}\t{:.3}\t{:.3}\t{:.3}\t{:.3}\t{}\t{}\t{}\t{}\t{}",
                name,
                head.bpm,
                head.confidence,
                head.beat_phase,
                head.first_audible,
                head.strong_entry,
                tail_bpm,
                tail_confidence,
                tail_phase,
                head_ms,
                tail_ms
            )
        }
        Err(error) => format!("EVAL\t{name}\tERROR\t{error}\t\t\t\t\t\t{head_ms}\t{tail_ms}"),
    }
}

/// AutoMix 过渡期响度评测：输出每首曲目的曲首/曲尾有效 RMS 与真实峰值，
/// 用于检查响度匹配修正与峰值余量在真实曲库上的分布。
/// 用法同上：`AUTOMIX_EVAL_LIST=/path/to/list.txt cargo test --features pro-formats --bin jlocal eval_automix_loudness -- --ignored --nocapture`
#[test]
#[ignore]
fn eval_automix_loudness() {
    use super::automix_analysis::{analyze_head_loudness, analyze_tail_loudness};

    let list_path =
        std::env::var("AUTOMIX_EVAL_LIST").expect("AUTOMIX_EVAL_LIST must point to a track list");
    let list = std::fs::read_to_string(&list_path).expect("track list readable");
    let paths: Vec<String> = list
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(ToOwned::to_owned)
        .collect();
    let threads = std::env::var("AUTOMIX_EVAL_THREADS")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(6)
        .max(1);
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .expect("eval thread pool");
    let rows: Vec<String> = pool.install(|| {
        paths
            .par_iter()
            .map(|path| {
                let name = Path::new(path)
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path.clone());
                let head_start = Instant::now();
                let head = analyze_head_loudness(path);
                let head_ms = head_start.elapsed().as_millis();
                let tail_start = Instant::now();
                let tail = analyze_tail_loudness(path);
                let tail_ms = tail_start.elapsed().as_millis();
                match (head, tail) {
                    (Ok(head), Ok(tail)) => format!(
                        "LOUD\t{}\t{:.4}\t{:.4}\t{:.4}\t{:.4}\t{}\t{}",
                        name, head.rms, head.peak, tail.rms, tail.peak, head_ms, tail_ms
                    ),
                    (head, tail) => format!(
                        "LOUD\t{}\tERROR\thead={:?}\ttail={:?}\t\t\t{}\t{}",
                        name,
                        head.err(),
                        tail.err(),
                        head_ms,
                        tail_ms
                    ),
                }
            })
            .collect()
    });
    for row in rows {
        println!("{row}");
    }
}
