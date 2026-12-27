//! Windows「启动即 Mini」下的启动扫描闸门。
//!
//! 旧流程在 Rust `setup` 里立刻自动扫描曲库，扫描期间会占用数据库与磁盘，
//! 导致 Mini 首屏唯一的封面请求被拖慢 1~2 秒。现在先让 Mini 首帧（尤其是封面）
//! 拿到后端，等前端进入完整主界面后再放行启动扫描；若用户一直停留在 Mini，
//! 则由超时兜底放行，避免扫描永久不执行。

use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;

#[derive(Clone)]
pub struct StartupScanGate {
    tx: Arc<watch::Sender<bool>>,
}

impl StartupScanGate {
    pub fn new() -> Self {
        let (tx, _rx) = watch::channel(false);
        Self { tx: Arc::new(tx) }
    }

    /// 放行启动扫描（幂等）
    pub fn trigger(&self) {
        let _ = self.tx.send(true);
    }

    /// 等待前端放行；超过 `fallback` 仍未放行则自动继续
    // 目前仅 Windows「启动即 Mini」流程调用；macOS 仍直接进主界面，保留供后续对齐。
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    pub async fn wait(&self, fallback: Duration) {
        let mut rx = self.tx.subscribe();
        if *rx.borrow() {
            return;
        }
        let _ = tokio::time::timeout(fallback, rx.wait_for(|released| *released)).await;
    }
}

impl Default for StartupScanGate {
    fn default() -> Self {
        Self::new()
    }
}
