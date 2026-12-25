use tauri::State;

use super::common::{get_music_folder_and_targets, ApiResponse};
use crate::database::Database;
use crate::path_validator::{resolve_path_in_music_folder, validate_audio_extension};
use crate::player::AudioPlayer;
use std::sync::atomic::{AtomicU64, Ordering};

/// 播放请求序号。
///
/// 加密歌曲（NCM/QMC）要先解密到缓存，可能耗时数秒；这期间用户完全可能点了
/// 别的歌。没有这个序号时，先点击的请求会在解密完成后「后发制人」，把用户
/// 最后点击的歌顶掉 —— 表现为「点了 B，几秒后自己跳回 A」。
///
/// 序号在**校验通过后、解密之前**领取，播放之前校验；过期请求直接放弃
/// （前端按 opId 丢弃旧响应，不会弹错）。
///
/// 必须在所有校验之后领号：非法请求（扩展名无效、越权、文件不存在）一旦领号，
/// 就会把正在进行中的**合法**请求判为过期并取消，等于让一次无效点击打断正常播放。
static PLAY_REQUEST_SEQ: AtomicU64 = AtomicU64::new(0);

/// 正在准备（校验/解密阶段）的播放请求状态：`(request_seq << 1) | pause_pending`。
///
/// 加密歌曲解密期间 `player.play()` 尚未调用，`PlayIntent` 还不知道这次播放；
/// 若此时用户点了暂停，`player.pause()` 看到的是 Stopped/无句柄而忽略，解密
/// 完成后歌曲仍会直接起播（S6-10）。本状态把暂停意图挂在**当前**请求序号上，
/// 解密完成后由 `play_song` 消费并调用 `play_paused`，让提交点按
/// Paused 落定（与 S6-07 的在途暂停语义衔接）。
static PENDING_PLAY: AtomicU64 = AtomicU64::new(0);

/// 领取新的播放请求序号（供 play_song 与外部文件播放共用）。
///
/// 领号同时登记准备态；随后到达的 pause/resume 可针对该请求登记/撤销启动暂停。
/// 之后新的 play 会覆盖准备态，过期请求的清理不得清掉新请求的状态（见 guard）。
pub(crate) fn claim_play_request_seq() -> u64 {
    let request_seq = PLAY_REQUEST_SEQ.fetch_add(1, Ordering::AcqRel) + 1;
    PENDING_PLAY.store(request_seq << 1, Ordering::Release);
    request_seq
}

fn mark_pending_play_paused(request_seq: u64) -> bool {
    // 只承认当前仍有效的请求序号：stop 等作废请求后，旧准备态不能再吃暂停。
    if request_seq != PLAY_REQUEST_SEQ.load(Ordering::Acquire) {
        return false;
    }
    let mut current = PENDING_PLAY.load(Ordering::Acquire);
    loop {
        if current == 0 || (current >> 1) != request_seq {
            return false;
        }
        if current & 1 != 0 {
            return true;
        }
        match PENDING_PLAY.compare_exchange_weak(
            current,
            current | 1,
            Ordering::AcqRel,
            Ordering::Acquire,
        ) {
            Ok(_) => return true,
            Err(actual) => current = actual,
        }
    }
}

fn clear_pending_play_pause(request_seq: u64) -> bool {
    let mut current = PENDING_PLAY.load(Ordering::Acquire);
    loop {
        if current == 0 || (current >> 1) != request_seq || current & 1 == 0 {
            return false;
        }
        match PENDING_PLAY.compare_exchange_weak(
            current,
            current & !1,
            Ordering::AcqRel,
            Ordering::Acquire,
        ) {
            Ok(_) => return true,
            Err(actual) => current = actual,
        }
    }
}

fn take_pending_play_start_paused(request_seq: u64) -> bool {
    let mut current = PENDING_PLAY.load(Ordering::Acquire);
    loop {
        if current == 0 || (current >> 1) != request_seq {
            return false;
        }
        match PENDING_PLAY.compare_exchange_weak(current, 0, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => return current & 1 != 0,
            Err(actual) => current = actual,
        }
    }
}

fn clear_pending_play_if_matches(request_seq: u64) {
    let mut current = PENDING_PLAY.load(Ordering::Acquire);
    loop {
        if current == 0 || (current >> 1) != request_seq {
            return;
        }
        match PENDING_PLAY.compare_exchange_weak(current, 0, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => return,
            Err(actual) => current = actual,
        }
    }
}

/// 一次播放准备期的作用域守卫：提前返回（解密失败/过期）时自动清理自己的队列项，
/// 但绝不覆盖后来新请求登记的准备态。
struct PendingPlayGuard {
    request_seq: u64,
}

impl PendingPlayGuard {
    fn attach(request_seq: u64) -> Self {
        Self { request_seq }
    }

    fn take_start_paused(&self) -> bool {
        take_pending_play_start_paused(self.request_seq)
    }
}

impl Drop for PendingPlayGuard {
    fn drop(&mut self) {
        clear_pending_play_if_matches(self.request_seq);
    }
}

/// 当前请求是否仍是最新一次播放请求。
pub(crate) fn is_current_play_request(request_seq: u64) -> bool {
    PLAY_REQUEST_SEQ.load(Ordering::Acquire) == request_seq
}

/// 作废所有尚未进入 `player.play()` 的播放请求（路径校验/解密等准备阶段）。
///
/// `stop_song` 必须调用：否则点播加密歌曲（NCM/QMC 解密可能耗时数秒）后按下
/// 停止，`player.stop()` 只推进播放代数（此时还没有在途 `player.play`），
/// 解密完成后旧请求仍通过 `is_current_play_request` 检查并开始播放。
/// 推进序号后，旧请求在 `player.play()` 前检查到过期直接放弃；之后的新播放
/// 会重新领号，不受影响。
pub(crate) fn invalidate_pending_play_requests() {
    PLAY_REQUEST_SEQ.fetch_add(1, Ordering::AcqRel);
}

#[tauri::command]
pub async fn play_song(
    player: State<'_, AudioPlayer>,
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<()>, String> {
    // 验证文件扩展名
    if !validate_audio_extension(&path) {
        return Ok(ApiResponse::err("Invalid audio file format"));
    }

    // 验证路径是否在音乐文件夹内，并取回 canonical 路径。
    // 后续用 canonical 路径打开文件，消除「校验 → 打开」之间符号链接被替换的
    // TOCTOU 窗口（原实现校验后仍用原始 path 打开，两者可能指向不同实体）。
    let (music_folder, secondary_targets) = match get_music_folder_and_targets(&db).await {
        Ok(v) => v,
        Err(e) => return Ok(ApiResponse::err(e)),
    };

    let path_for_check = path.clone();
    let resolved = tokio::task::spawn_blocking(move || {
        resolve_path_in_music_folder(&path_for_check, &music_folder, &secondary_targets)
    })
    .await
    .map_err(|e| e.to_string())?;

    let safe_path = match resolved {
        Some(p) => p,
        None => {
            // 区分「文件不存在」与「越权」以保持原有错误语义
            let path_for_exists = path.clone();
            let exists = tokio::task::spawn_blocking(move || {
                std::path::Path::new(&path_for_exists).exists()
            })
            .await
            .map_err(|e| e.to_string())?;
            return Ok(ApiResponse::err(if exists {
                "Access denied: path outside music folder"
            } else {
                "File not found"
            }));
        }
    };

    // 校验全部通过后再领号：后面的解密可能耗时数秒，期间的任何新点击都会
    // 让本次请求过期（非法请求不领号，不会误杀进行中的合法请求）
    let request_seq = claim_play_request_seq();
    let pending_guard = PendingPlayGuard::attach(request_seq);

    // H3 优化：删除 probe_audio_file 预探测，直接调用 player.play()。
    // play() 内部 DsdDecoder::new 已含 symphonia probe，失败返回 Err，
    // 省去一次文件 I/O + format probe，切歌延迟降 30-50%。
    // 注意：用 canonical 路径打开音频；DB 仍用原始 path（二级文件夹歌曲在 DB 中
    // 记录的是符号链接路径，canonical 后无法匹配）。
    //
    // 加密格式（NCM/QMC 等）在底层解密到应用缓存后再播放：界面上没有任何
    // 解锁入口，用户感知到的只是「这首歌能播」；播放次数/历史仍记在原 path。
    let playback_path = match crate::converter::prepare_playback_path(db.inner(), &safe_path).await
    {
        Ok(path) => path,
        Err(e) => return Ok(ApiResponse::err(e)),
    };

    // 解密期间用户点了别的歌 → 本次请求已过期，放弃播放，
    // 否则会把最后点击的那首顶掉（见 PLAY_REQUEST_SEQ 注释）
    if !is_current_play_request(request_seq) {
        tracing::info!(
            "Play request superseded during decrypt preparation: {}",
            playback_path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
        );
        return Ok(ApiResponse::err("Play request superseded"));
    }

    // 解密期间 pause_song 可能已登记启动暂停；原子取出并清除准备态，
    // 交由 play_paused 在音频提交点落定为 Paused（S6-10）。
    let start_paused = pending_guard.take_start_paused();
    drop(pending_guard);
    let path_for_play = playback_path.to_string_lossy();
    let play_result = if start_paused {
        // 解密期间用户按了暂停：新句柄直接以暂停态提交。
        player.play_paused(&path_for_play).await
    } else {
        player.play(&path_for_play).await
    };
    match play_result {
        Ok(_) => {
            // 播放次数在 play 成功后递增（play 成功即证明可解码）
            // 语义为"用户尝试播放的次数"，而非"完整播放次数"
            if let Err(e) = db.increment_play_count(&path).await {
                tracing::warn!("Failed to increment play count: {}", e);
            }
            Ok(ApiResponse::ok(()))
        }
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[tauri::command]
pub async fn pause_song(player: State<'_, AudioPlayer>) -> Result<ApiResponse<()>, String> {
    // 解密/准备阶段播放尚未进入 player.play()：把暂停意图登记到当前请求，
    // 解密完成后按 Paused 提交；同时仍暂停当前可能还在播的上一首（S6-10）。
    let request_seq = PLAY_REQUEST_SEQ.load(Ordering::Acquire);
    let _ = mark_pending_play_paused(request_seq);
    match player.pause().await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[tauri::command]
pub async fn resume_song(player: State<'_, AudioPlayer>) -> Result<ApiResponse<()>, String> {
    // 准备阶段先 pause 再 resume：撤销启动暂停，让解密完成后的播放正常起播。
    let request_seq = PLAY_REQUEST_SEQ.load(Ordering::Acquire);
    let _ = clear_pending_play_pause(request_seq);
    match player.resume().await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[tauri::command]
pub async fn stop_song(player: State<'_, AudioPlayer>) -> Result<ApiResponse<()>, String> {
    // 先作废仍在解密/校验中的待播请求，再停止当前播放；两步之间到达的新播放
    // 会领到新序号并正常排队，不会被误作废。
    invalidate_pending_play_requests();
    match player.stop().await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[tauri::command]
pub async fn seek_song(
    player: State<'_, AudioPlayer>,
    time: f64,
) -> Result<ApiResponse<()>, String> {
    // Duration::from_secs_f64 在 NaN/Infinity/负数时会 panic，必须在入口拦截
    if !time.is_finite() || time < 0.0 {
        return Ok(ApiResponse::err("Invalid seek time"));
    }
    // 校验上界：不允许 seek 超过当前歌曲 duration
    // 用轻量 get_duration() 替代 get_state()，避免 handle lock + kira 同步 + clone
    if let Some(duration) = player.get_duration().await {
        if duration > 0.0 && time > duration {
            return Ok(ApiResponse::err("Seek time exceeds duration"));
        }
    }
    match player.seek(time).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[tauri::command]
pub async fn set_volume(
    player: State<'_, AudioPlayer>,
    volume: f32,
) -> Result<ApiResponse<()>, String> {
    // 入口校验音量范围
    if !(0.0..=1.0).contains(&volume) {
        return Ok(ApiResponse::err("Volume must be between 0.0 and 1.0"));
    }
    match player.set_volume(volume).await {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

/// 播放曲库之外的文件（文件关联 / 右键用 JlocalMusic 打开）。
///
/// 与 `play_song` 的区别：绕过「必须在音乐文件夹内」的校验，但仍校验扩展名、
/// 文件存在且为普通文件、拒绝系统敏感路径；不写播放次数/历史（未入库歌曲
/// 的 `play_counts` / `play_history` 有外键，本来也写不进去）。
#[tauri::command]
pub async fn play_external_file(
    player: State<'_, AudioPlayer>,
    db: State<'_, Database>,
    path: String,
) -> Result<ApiResponse<()>, String> {
    if !validate_audio_extension(&path) {
        return Ok(ApiResponse::err("Invalid audio file format"));
    }
    let path_for_check = path.clone();
    let resolved = tokio::task::spawn_blocking(move || {
        let p = std::path::Path::new(&path_for_check);
        let canonical = p.canonicalize().ok()?;
        if !canonical.is_file() {
            return None;
        }
        if crate::path_validator::is_sensitive_path(&canonical) {
            return None;
        }
        Some(canonical)
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(safe_path) = resolved else {
        return Ok(ApiResponse::err("File not found"));
    };

    let request_seq = claim_play_request_seq();
    let pending_guard = PendingPlayGuard::attach(request_seq);
    let playback_path = match crate::converter::prepare_playback_path(db.inner(), &safe_path).await
    {
        Ok(path) => path,
        Err(e) => return Ok(ApiResponse::err(e)),
    };
    if !is_current_play_request(request_seq) {
        return Ok(ApiResponse::err("Play request superseded"));
    }
    let start_paused = pending_guard.take_start_paused();
    drop(pending_guard);
    let path_for_play = playback_path.to_string_lossy();
    let play_result = if start_paused {
        player.play_paused(&path_for_play).await
    } else {
        player.play(&path_for_play).await
    };
    match play_result {
        Ok(_) => Ok(ApiResponse::ok(())),
        Err(e) => Ok(ApiResponse::err(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    /// 这些用例共享全局请求序号/准备态，串行执行避免并行测试互相干扰。
    static PLAY_SEQ_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn reset_play_seq_state() {
        PLAY_REQUEST_SEQ.store(0, Ordering::SeqCst);
        PENDING_PLAY.store(0, Ordering::SeqCst);
    }

    #[test]
    fn stop_invalidates_pending_play_request_but_not_newer_play() {
        let _serial = PLAY_SEQ_TEST_LOCK.lock().unwrap();
        reset_play_seq_state();
        // S6-11：解密/准备阶段领号后按停止，旧请求必须过期，不能随后起播。
        let pending = claim_play_request_seq();
        let _guard = PendingPlayGuard::attach(pending);
        assert!(is_current_play_request(pending));
        invalidate_pending_play_requests();
        assert!(!is_current_play_request(pending));
        // 停止推进序号后，暂停不能再挂到已作废请求上。
        assert!(!mark_pending_play_paused(pending));

        // 停止之后的新播放正常领取新序号，旧请求依然过期。
        let next_play = claim_play_request_seq();
        assert!(is_current_play_request(next_play));
        assert!(!is_current_play_request(pending));
        drop(_guard);
        reset_play_seq_state();
    }

    #[test]
    fn pending_play_pause_is_consumed_as_start_paused() {
        let _serial = PLAY_SEQ_TEST_LOCK.lock().unwrap();
        reset_play_seq_state();
        // S6-10：解密期间 pause → 准备态记暂停 → play 提交时消费为 start_paused。
        let request_seq = claim_play_request_seq();
        let guard = PendingPlayGuard::attach(request_seq);

        let pause_seq = PLAY_REQUEST_SEQ.load(Ordering::Acquire);
        assert!(mark_pending_play_paused(pause_seq));
        assert!(guard.take_start_paused());
        // 消费后准备态清零，后续 pause 不会再挂到这次已进入播放的请求上。
        assert!(!mark_pending_play_paused(pause_seq));
        assert!(!guard.take_start_paused());
        drop(guard);
        reset_play_seq_state();
    }

    #[test]
    fn pending_play_resume_clears_start_pause() {
        let _serial = PLAY_SEQ_TEST_LOCK.lock().unwrap();
        reset_play_seq_state();
        // S6-10：解密期间 pause 后又被 resume 撤销，最终应按正常播放起播。
        let request_seq = claim_play_request_seq();
        let guard = PendingPlayGuard::attach(request_seq);
        assert!(mark_pending_play_paused(request_seq));
        assert!(clear_pending_play_pause(request_seq));
        assert!(!clear_pending_play_pause(request_seq));
        assert!(!guard.take_start_paused());
        drop(guard);
        reset_play_seq_state();
    }

    #[test]
    fn superseded_pending_play_pause_does_not_steal_newer_request() {
        let _serial = PLAY_SEQ_TEST_LOCK.lock().unwrap();
        reset_play_seq_state();
        // S6-10：A 解密期间用户又点了 B；pause 属于 B，A 的清理/消费不能碰 B 的暂停。
        let seq_a = claim_play_request_seq();
        let guard_a = PendingPlayGuard::attach(seq_a);
        let seq_b = claim_play_request_seq();
        let guard_b = PendingPlayGuard::attach(seq_b);

        assert!(!mark_pending_play_paused(seq_a));
        assert!(!guard_a.take_start_paused());
        assert!(mark_pending_play_paused(seq_b));
        // A 过期返回（drop）不能清掉 B 的暂停位。
        drop(guard_a);
        assert!(guard_b.take_start_paused());
        drop(guard_b);
        reset_play_seq_state();
    }
}
