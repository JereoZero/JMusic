use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot};
use tracing::{debug, warn};

use crate::database::Database;

/// 播放次数已写入数据库（前端据此只更新内存计数，不再直接写库）。
pub(crate) const PLAY_COUNTED_EVENT: &str = "play_counted";
/// 播放历史已写入数据库（前端据此刷新播放历史缓存）。
pub(crate) const PLAY_HISTORY_SETTLED_EVENT: &str = "play_history_settled";

type EventSink = Arc<dyn Fn(&str, serde_json::Value) + Send + Sync + 'static>;

#[derive(Debug, Clone)]
struct ActiveSession {
    id: u64,
    source_path: String,
}

#[derive(Default)]
struct SettlementState {
    next_session_id: u64,
    active: Option<ActiveSession>,
}

enum SettlementCommand {
    CountStarted {
        session_id: u64,
        path: String,
    },
    SettleHistory {
        session_id: u64,
        path: String,
        duration: i64,
        completed: bool,
    },
    Flush(oneshot::Sender<()>),
}

/// 播放结算的唯一后端权威入口。
///
/// 维护当前唯一播放会话，把计数与历史写入串行投递给独立的异步 worker：
/// - 不持有音频 / state 锁等待 SQLite，避免阻塞播放控制；
/// - 同一会话只启动一次计数、最多结算一次历史；
/// - 数据库写入成功后再 emit 事件，前端只消费事件更新内存与缓存。
#[derive(Clone)]
pub(super) struct PlaySettlement {
    state: Arc<Mutex<SettlementState>>,
    tx: mpsc::UnboundedSender<SettlementCommand>,
}

impl PlaySettlement {
    pub(super) fn new(db: Database, app_handle: AppHandle) -> Self {
        let sink: EventSink = Arc::new(move |event, payload| {
            if let Err(e) = app_handle.emit(event, payload) {
                debug!("Failed to emit {event}: {e}");
            }
        });
        Self::spawn(db, sink)
    }

    fn spawn(db: Database, sink: EventSink) -> Self {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let worker = async move {
            while let Some(command) = rx.recv().await {
                match command {
                    SettlementCommand::CountStarted { session_id, path } => {
                        match db.increment_play_count(&path).await {
                            Ok(true) => sink(
                                PLAY_COUNTED_EVENT,
                                serde_json::json!({
                                    "sessionId": session_id,
                                    "path": path
                                }),
                            ),
                            Ok(false) => {
                                debug!("Play count skipped for song outside library: {}", path)
                            }
                            Err(e) => warn!("Failed to persist play count for {}: {}", path, e),
                        }
                    }
                    SettlementCommand::SettleHistory {
                        session_id,
                        path,
                        duration,
                        completed,
                    } => match db.add_play_history(&path, duration, completed).await {
                        Ok(true) => sink(
                            PLAY_HISTORY_SETTLED_EVENT,
                            serde_json::json!({
                                "sessionId": session_id,
                                "path": path,
                                "duration": duration,
                                "completed": completed
                            }),
                        ),
                        Ok(false) => {
                            debug!("Play history skipped for song outside library: {}", path)
                        }
                        Err(e) => warn!("Failed to persist play history for {}: {}", path, e),
                    },
                    SettlementCommand::Flush(ack) => {
                        let _ = ack.send(());
                    }
                }
            }
        };
        if tokio::runtime::Handle::try_current().is_ok() {
            tokio::spawn(worker);
        } else {
            tauri::async_runtime::spawn(worker);
        }
        Self {
            state: Arc::new(Mutex::new(SettlementState::default())),
            tx,
        }
    }

    fn lock_state(&self) -> std::sync::MutexGuard<'_, SettlementState> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn enqueue_settle(&self, session: &ActiveSession, duration_secs: f64, completed: bool) {
        let duration = normalize_play_history_duration(duration_secs);
        let command = SettlementCommand::SettleHistory {
            session_id: session.id,
            path: session.source_path.clone(),
            duration,
            completed,
        };
        if self.tx.send(command).is_err() {
            debug!(
                "Settlement worker unavailable; dropped history for {}",
                session.source_path
            );
        }
    }

    fn create_session_locked(&self, state: &mut SettlementState, source_path: &str) -> u64 {
        state.next_session_id += 1;
        let session = ActiveSession {
            id: state.next_session_id,
            source_path: source_path.to_string(),
        };
        state.active = Some(session.clone());
        if self
            .tx
            .send(SettlementCommand::CountStarted {
                session_id: session.id,
                path: session.source_path.clone(),
            })
            .is_err()
        {
            debug!(
                "Settlement worker unavailable; dropped play count for {}",
                session.source_path
            );
        }
        session.id
    }

    /// 普通播放起播成功（包括以暂停态提交的新曲）：为曲库原始路径开启新会话并记一次播放次数。
    ///
    /// 正常情况下旧会话已经在新曲停止旧 handle 时结算；这里若发现残留旧会话，
    /// 兜底按未完成结算，避免会话泄漏或重复计数。
    pub(super) fn start_session(&self, source_path: &str) -> u64 {
        let mut state = self.lock_state();
        if let Some(previous) = state.active.take() {
            warn!(
                "PlaySettlement: new session started before previous session settled ({} -> {})",
                previous.source_path, source_path
            );
            self.enqueue_settle(&previous, 0.0, false);
        }
        self.create_session_locked(&mut state, source_path)
    }

    /// 结算当前会话的播放历史（自然结束 / 停止 / 切换 / 异常结束）。
    ///
    /// 取出 active 是幂等的：重复调用或当前无会话时 no-op，不会重复写历史。
    pub(super) fn settle_active(&self, duration_secs: f64, completed: bool) {
        let session = self.lock_state().active.take();
        if let Some(session) = session {
            self.enqueue_settle(&session, duration_secs, completed);
        }
    }

    /// Gapless 无缝晋升：原子完成「上一首按完整播放结算 + 下一首开启新会话计数」。
    pub(super) fn advance_session(
        &self,
        previous_duration_secs: f64,
        next_source_path: &str,
    ) -> u64 {
        let mut state = self.lock_state();
        if let Some(previous) = state.active.take() {
            self.enqueue_settle(&previous, previous_duration_secs, true);
        }
        self.create_session_locked(&mut state, next_source_path)
    }

    /// 等待当前队列中已投递的结算命令全部处理完（用于应用退出前落盘）。
    pub(super) async fn flush(&self) {
        let (ack_tx, ack_rx) = oneshot::channel();
        if self.tx.send(SettlementCommand::Flush(ack_tx)).is_ok() {
            let _ = ack_rx.await;
        }
    }

    #[cfg(test)]
    fn new_for_test(db: Database, sink: EventSink) -> Self {
        Self::spawn(db, sink)
    }

    #[cfg(test)]
    fn active_session_id(&self) -> Option<u64> {
        self.lock_state().active.as_ref().map(|session| session.id)
    }
}

fn normalize_play_history_duration(duration_secs: f64) -> i64 {
    if !duration_secs.is_finite() {
        return 0;
    }
    duration_secs.max(0.0).min(i64::MAX as f64).floor() as i64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::test_support::{make_song, setup_db};
    use std::sync::Mutex as StdMutex;

    type RecordedEvents = Arc<StdMutex<Vec<(String, serde_json::Value)>>>;

    fn recording_sink() -> (EventSink, RecordedEvents) {
        let events = Arc::new(StdMutex::new(Vec::new()));
        let events_clone = events.clone();
        let sink: EventSink = Arc::new(move |event, payload| {
            events_clone
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .push((event.to_string(), payload));
        });
        (sink, events)
    }

    #[tokio::test]
    async fn start_and_settle_writes_db_and_emits_once() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/a.mp3", "A")])
            .await
            .unwrap();
        let (sink, events) = recording_sink();
        let settlement = PlaySettlement::new_for_test(db.clone(), sink);

        let first_id = settlement.start_session("/music/a.mp3");
        settlement.flush().await;
        assert_eq!(first_id, 1);
        assert_eq!(
            db.get_play_count_map().await.unwrap().get("/music/a.mp3"),
            Some(&1)
        );
        {
            let events = events.lock().unwrap();
            assert_eq!(events.len(), 1);
            assert_eq!(events[0].0, PLAY_COUNTED_EVENT);
            assert_eq!(events[0].1["sessionId"], 1);
            assert_eq!(events[0].1["path"], "/music/a.mp3");
        }

        // 同一会话重复结算只写一条历史；duration 按秒向下取整。
        settlement.settle_active(123.9, true);
        settlement.settle_active(45.0, false);
        settlement.flush().await;

        let history = db.get_play_history(None).await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].path, "/music/a.mp3");
        // 历史接口返回歌曲总时长，已播放位置仍以事件/原始表字段为准。
        assert_eq!(history[0].duration, Some(180.0));
        assert_eq!(history[0].completed, Some(1));
        assert_eq!(settlement.active_session_id(), None);
        {
            let events = events.lock().unwrap();
            assert_eq!(events.len(), 2);
            assert_eq!(events[1].0, PLAY_HISTORY_SETTLED_EVENT);
            assert_eq!(events[1].1["sessionId"], 1);
            assert_eq!(events[1].1["duration"], 123);
            assert_eq!(events[1].1["completed"], true);
        }

        // 暂停/恢复不新建会话；再次播放同一首才开启新会话并再计一次数。
        let second_id = settlement.start_session("/music/a.mp3");
        settlement.flush().await;
        assert_eq!(second_id, 2);
        assert_eq!(
            db.get_play_count_map().await.unwrap().get("/music/a.mp3"),
            Some(&2)
        );
        assert_eq!(settlement.active_session_id(), Some(2));
    }

    #[tokio::test]
    async fn advance_session_settles_previous_completed_and_counts_next() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[
            make_song("/music/current.mp3", "Current"),
            make_song("/music/next.mp3", "Next"),
        ])
        .await
        .unwrap();
        let (sink, events) = recording_sink();
        let settlement = PlaySettlement::new_for_test(db.clone(), sink);

        settlement.start_session("/music/current.mp3");
        let next_id = settlement.advance_session(180.2, "/music/next.mp3");
        settlement.flush().await;

        assert_eq!(next_id, 2);
        let counts = db.get_play_count_map().await.unwrap();
        assert_eq!(counts.get("/music/current.mp3"), Some(&1));
        assert_eq!(counts.get("/music/next.mp3"), Some(&1));

        let history = db.get_play_history(None).await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].path, "/music/current.mp3");
        assert_eq!(history[0].duration, Some(180.0));
        assert_eq!(history[0].completed, Some(1));

        let events = events.lock().unwrap();
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].0, PLAY_COUNTED_EVENT);
        assert_eq!(events[0].1["path"], "/music/current.mp3");
        assert_eq!(events[1].0, PLAY_HISTORY_SETTLED_EVENT);
        assert_eq!(events[1].1["sessionId"], 1);
        assert_eq!(events[1].1["completed"], true);
        assert_eq!(events[2].0, PLAY_COUNTED_EVENT);
        assert_eq!(events[2].1["sessionId"], 2);
        assert_eq!(events[2].1["path"], "/music/next.mp3");
    }

    #[tokio::test]
    async fn unknown_song_is_noop_without_events() {
        let (db, _tmp) = setup_db().await;
        let (sink, events) = recording_sink();
        let settlement = PlaySettlement::new_for_test(db.clone(), sink);

        settlement.start_session("/music/not-in-library.mp3");
        settlement.settle_active(90.0, false);
        settlement.flush().await;

        assert!(db.get_play_count_map().await.unwrap().is_empty());
        assert!(db.get_play_history(None).await.unwrap().is_empty());
        assert!(events.lock().unwrap().is_empty());
    }

    #[test]
    fn duration_normalization_handles_invalid_and_negative_values() {
        assert_eq!(normalize_play_history_duration(0.0), 0);
        assert_eq!(normalize_play_history_duration(12.9), 12);
        assert_eq!(normalize_play_history_duration(-5.0), 0);
        assert_eq!(normalize_play_history_duration(f64::NAN), 0);
        assert_eq!(normalize_play_history_duration(f64::INFINITY), 0);
    }
}
