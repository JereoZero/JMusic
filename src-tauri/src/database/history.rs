use super::*;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

/// 播放历史上限（轮转封顶）。前端历史视图最多展示数百条，一万条足够回溯；
/// 超出后按 played_at 丢最旧行，防止该表随使用时长无上限膨胀。
const PLAY_HISTORY_MAX: i64 = 10_000;

/// 播放历史写入计数：轮转不必每次播放都跑一遍 1 万行的 NOT IN 删除，
/// 每 100 次（以及进程内首次写入）清理一次即可，最多多保留 99 行。
static PLAY_HISTORY_WRITES: AtomicU64 = AtomicU64::new(0);

impl Database {
    /// 增加播放次数，返回是否实际写入（歌曲不在曲库时 no-op 返回 false）。
    ///
    /// play_counts 是播放次数的唯一真源（count + last_played）。
    /// 其 path 有外键指向 songs(path)（ON DELETE CASCADE），播放未入库文件时
    /// 直接 INSERT 会抛 `FOREIGN KEY constraint failed`。用 EXISTS 子查询守卫，
    /// 未入库时插入 0 行，而不是让整个写入失败。
    pub async fn increment_play_count(&self, path: &str) -> Result<bool, DatabaseError> {
        let result = sqlx::query(
            r#"
            INSERT INTO play_counts (path, count, last_played)
            SELECT ?, 1, CURRENT_TIMESTAMP
            WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
            ON CONFLICT(path) DO UPDATE SET 
                count = count + 1,
                last_played = CURRENT_TIMESTAMP
            "#,
        )
        .bind(path)
        .bind(path)
        .execute(&self.pool)
        .await?;

        Ok(result.rows_affected() > 0)
    }

    /// 记录完整的播放历史，返回是否实际写入（歌曲不在曲库时 no-op 返回 false）。
    ///
    /// play_history.path 有外键指向 songs(path)（ON DELETE CASCADE），
    /// 播放未入库文件时直接 INSERT 会抛 `FOREIGN KEY constraint failed`。
    /// 用 EXISTS 子查询守卫：未入库时插入 0 行（历史记录本就通过 JOIN songs 展示，
    /// 不存在于 songs 的记录也查不出来）。
    pub async fn add_play_history(
        &self,
        path: &str,
        duration: i64,
        completed: bool,
    ) -> Result<bool, DatabaseError> {
        let mut tx = self.pool.begin().await?;

        let result = sqlx::query(
            r#"
            INSERT INTO play_history (path, duration, completed)
            SELECT ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
            "#,
        )
        .bind(path)
        .bind(duration)
        .bind(if completed { 1 } else { 0 })
        .bind(path)
        .execute(&mut *tx)
        .await?;
        let inserted = result.rows_affected() > 0;

        // 轮转：每 100 次写入（及进程内首次写入）清理一次，避免每次播放
        // 都对 1 万行做 NOT IN 删除；代价是最多多保留 99 条旧记录。
        let writes = PLAY_HISTORY_WRITES.fetch_add(1, Ordering::Relaxed) + 1;
        if writes == 1 || writes.is_multiple_of(100) {
            Self::trim_play_history(&mut tx, PLAY_HISTORY_MAX).await?;
        }

        tx.commit().await?;

        debug!(
            "Recorded play history: {} duration={}s completed={}",
            path, duration, completed
        );

        Ok(inserted)
    }

    /// 保留最新 `max` 条播放历史，删除更旧的。
    ///
    /// 按 played_at DESC + id DESC 保序（同一秒内多条靠 id 决定新旧）。
    /// 表内记录未超上限时子查询覆盖全部行 → NOT IN 不命中任何行 → 0 删除，
    /// 开销仅为一次索引扫描，远小于无轮转时长期膨胀的磁盘代价。
    async fn trim_play_history(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        max: i64,
    ) -> Result<(), DatabaseError> {
        sqlx::query(
            r#"
            DELETE FROM play_history
            WHERE id NOT IN (
                SELECT id FROM play_history ORDER BY played_at DESC, id DESC LIMIT ?1
            )
            "#,
        )
        .bind(max)
        .execute(&mut **tx)
        .await?;
        Ok(())
    }

    /// 一次性取回所有歌曲的播放次数（path -> count），供前端启动时拉取并做 O(1) 查询。
    /// 只返回 count > 0 的行；play_counts 以 path 为主键，查询量只与有播放记录的歌曲数相关。
    pub async fn get_play_count_map(&self) -> Result<HashMap<String, i64>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, i64)>(
            "SELECT path, count FROM play_counts WHERE count > 0",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows.into_iter().collect())
    }

    /// 获取播放次数统计
    /// 获取每首歌最近一次播放时间（path -> UNIX 毫秒），用于「最近播放」排序。
    pub async fn get_play_last_played_map(&self) -> Result<HashMap<String, i64>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, Option<i64>)>(
            "SELECT path, CAST(strftime('%s', last_played) AS INTEGER) * 1000 \
             FROM play_counts WHERE last_played IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .filter_map(|(path, ts)| ts.map(|v| (path, v)))
            .collect())
    }

    /// 仅测试用：验证 `increment_play_count` 的双真源同步（前端只通过
    /// [`Self::get_play_count_map`] 一次性读取整表）
    #[cfg(test)]
    pub async fn get_play_counts(&self) -> Result<Vec<(String, i64)>, DatabaseError> {
        let counts = sqlx::query_as::<_, (String, i64)>(
            "SELECT path, count FROM play_counts ORDER BY count DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(counts)
    }

    /// 获取歌曲的播放次数
    /// 仅测试用（同上）
    #[cfg(test)]
    pub async fn get_song_play_count(&self, path: &str) -> Result<i64, DatabaseError> {
        let count: Option<i64> = sqlx::query_scalar("SELECT count FROM play_counts WHERE path = ?")
            .bind(path)
            .fetch_optional(&self.pool)
            .await?;

        Ok(count.unwrap_or(0))
    }

    /// 获取播放历史。
    ///
    /// 返回的 `duration` 是歌曲总时长（`songs.duration`），供历史列表展示与队列恢复；
    /// `play_history.duration` 仍保留本次已播放位置，不通过该接口暴露。
    pub async fn get_play_history(
        &self,
        limit: Option<i64>,
    ) -> Result<Vec<PlayHistory>, DatabaseError> {
        let limit = limit.filter(|&l| l > 0).unwrap_or(100).min(1000);

        let history = sqlx::query_as::<_, PlayHistory>(
            r#"
            SELECT
                h.id,
                h.path,
                h.played_at,
                s.duration AS duration,
                h.completed,
                s.title,
                s.artist,
                s.album
            FROM play_history h
            JOIN songs s ON h.path = s.path
            ORDER BY h.played_at DESC, h.id DESC
            LIMIT ?
            "#,
        )
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;

        Ok(history)
    }

    /// 获取最后播放的歌曲（restoreLastSong 后端兜底：前端无 lastSongPath 时使用）
    pub async fn get_last_played_song(&self) -> Result<Option<Song>, DatabaseError> {
        let song = sqlx::query_as::<_, Song>(
            r#"
            SELECT
                s.id,
                s.title,
                s.artist,
                s.album,
                s.album_artist,
                s.duration,
                s.path,
                NULL as cover,
                s.created_at
            FROM play_counts p
            JOIN songs s ON p.path = s.path
            ORDER BY p.last_played DESC
            LIMIT 1
            "#,
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(song)
    }

    /// 清空播放历史与播放次数。
    ///
    /// 注意 `play_counts.last_played` 会被一并清掉，这会影响
    /// [`Self::get_last_played_song`] 的兜底 —— 清空历史后不再有「上次播放」是合理的。
    pub async fn clear_play_history(&self) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM play_history")
            .execute(&mut *tx)
            .await?;

        sqlx::query("DELETE FROM play_counts")
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::test_support::{insert_song, make_song, setup_db};

    #[tokio::test]
    async fn test_get_play_counts_empty() {
        let (db, _tmp) = setup_db().await;
        let counts = db.get_play_counts().await.unwrap();
        assert!(counts.is_empty());
    }

    #[tokio::test]
    async fn test_increment_play_count_and_get() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/count.mp3", "Counted")])
            .await
            .unwrap();

        db.increment_play_count("/music/count.mp3").await.unwrap();
        db.increment_play_count("/music/count.mp3").await.unwrap();

        let counts = db.get_play_counts().await.unwrap();
        assert_eq!(counts.len(), 1);
        assert_eq!(counts[0].0, "/music/count.mp3");
        assert_eq!(counts[0].1, 2);

        // 一次性整表 map（前端启动时只发这一条查询）
        let map = db.get_play_count_map().await.unwrap();
        assert_eq!(map.get("/music/count.mp3"), Some(&2));

        // 单首播放次数查询
        let n = db.get_song_play_count("/music/count.mp3").await.unwrap();
        assert_eq!(n, 2);

        // 不存在的歌曲应返回 0
        let n = db.get_song_play_count("/nonexistent.mp3").await.unwrap();
        assert_eq!(n, 0);
    }

    #[tokio::test]
    async fn test_get_last_played_song_empty() {
        let (db, _tmp) = setup_db().await;
        let song = db.get_last_played_song().await.unwrap();
        assert!(song.is_none(), "空库（无播放记录）应返回 None");
    }

    #[tokio::test]
    async fn test_get_last_played_song_after_play() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/last.mp3", "LastSong")])
            .await
            .unwrap();
        db.increment_play_count("/music/last.mp3").await.unwrap();

        let last = db
            .get_last_played_song()
            .await
            .unwrap()
            .expect("应返回最后播放歌曲");
        assert_eq!(last.path, "/music/last.mp3");
        assert_eq!(last.title, "LastSong");
    }

    #[tokio::test]
    async fn test_get_last_played_song_excludes_unplayed() {
        // 未播放的歌曲不应被返回
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/silent.mp3", "Silent")])
            .await
            .unwrap();
        let last = db.get_last_played_song().await.unwrap();
        assert!(last.is_none(), "歌曲未播放，应返回 None");
    }

    #[tokio::test]
    async fn test_add_and_get_play_history() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/hist.mp3", "HistSong")])
            .await
            .unwrap();

        db.add_play_history("/music/hist.mp3", 180, true)
            .await
            .unwrap();
        db.add_play_history("/music/hist.mp3", 90, false)
            .await
            .unwrap();

        let history = db.get_play_history(None).await.unwrap();
        assert_eq!(history.len(), 2);
        // 同一秒内的多条记录（CURRENT_TIMESTAMP 只到秒）必须按 id 倒序，
        // 否则「刚刚播放的」可能排在旧记录后面，与 trim 口径也不一致。
        assert!(history[0].id > history[1].id, "同一时间戳应新记录在前");
        assert_eq!(history[0].completed, Some(0));
        assert_eq!(history[1].completed, Some(1));
        assert_eq!(history[0].title.as_deref(), Some("HistSong"));
    }

    #[tokio::test]
    async fn test_play_history_same_timestamp_orders_newest_first() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;

        db.add_play_history("/music/a.mp3", 10, false)
            .await
            .unwrap();
        db.add_play_history("/music/b.mp3", 20, false)
            .await
            .unwrap();
        db.add_play_history("/music/a.mp3", 30, true).await.unwrap();

        // 强制三条记录落在同一秒，模拟连续快速切歌
        sqlx::query("UPDATE play_history SET played_at = '2026-01-01 00:00:00'")
            .execute(&db.pool)
            .await
            .unwrap();

        let history = db.get_play_history(Some(10)).await.unwrap();
        let ids: Vec<i64> = history.iter().map(|h| h.id).collect();
        assert_eq!(ids.len(), 3);
        assert!(
            ids.windows(2).all(|w| w[0] > w[1]),
            "同一秒记录应按 id 倒序: {:?}",
            ids
        );
        assert_eq!(history[0].duration, Some(180.0), "最新一条在最前");
    }

    #[tokio::test]
    async fn test_get_play_history_returns_song_total_duration() {
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/long.mp3", "LongSong");
        song.duration = 245.5;
        db.upsert_songs(&[song]).await.unwrap();

        // 已播放位置与歌曲总时长不同，历史接口应返回总时长。
        db.add_play_history("/music/long.mp3", 30, false)
            .await
            .unwrap();

        let history = db.get_play_history(Some(10)).await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].duration, Some(245.5));

        // 原始播放位置仍保留在 play_history 中，未被改写。
        let played_position: Option<i64> =
            sqlx::query_scalar("SELECT duration FROM play_history WHERE path = ?")
                .bind("/music/long.mp3")
                .fetch_one(&db.pool)
                .await
                .unwrap();
        assert_eq!(played_position, Some(30));
    }

    #[tokio::test]
    async fn test_increment_play_count_unknown_song_ignored() {
        let (db, _tmp) = setup_db().await;
        db.increment_play_count("/music/not_scanned.mp3")
            .await
            .expect("未入库歌曲递增播放次数不应触发外键错误");
        assert!(db.get_play_counts().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_add_play_history_unknown_song_ignored() {
        let (db, _tmp) = setup_db().await;
        db.add_play_history("/music/not_scanned.mp3", 180, true)
            .await
            .expect("未入库歌曲记录播放历史不应触发外键错误");
        assert!(db.get_play_history(None).await.unwrap().is_empty());
    }

    // ===== 播放历史轮转 =====

    #[tokio::test]
    async fn test_trim_play_history_keeps_newest_and_respects_max() {
        // 回归：play_history 此前无上限，每次播放插入且永不清理，
        // 长期使用会持续膨胀。轮转必须「丢最旧、保最新、封顶」。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;

        for i in 0..10 {
            db.add_play_history("/music/a.mp3", 60, true).await.unwrap();
            // played_at 默认 CURRENT_TIMESTAMP 秒精度，同秒多条靠 id 决定新旧；
            // 用固定基准时间，避免机器负载高时断言里的 now 漂移导致偶发失败
            sqlx::query("UPDATE play_history SET played_at = datetime('2026-01-01 00:00:00', '+' || ? || ' seconds') WHERE id = (SELECT MAX(id) FROM play_history)")
                .bind(i)
                .execute(&db.pool)
                .await
                .unwrap();
        }

        let mut tx = db.pool.begin().await.unwrap();
        Database::trim_play_history(&mut tx, 4).await.unwrap();
        tx.commit().await.unwrap();

        let remaining: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM play_history")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(remaining, 4, "应封顶到 max");

        // 保留的必须是最新 4 条（+9/+8/+7/+6 秒），最旧的 +0~+5 被丢弃
        let oldest_kept: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM play_history WHERE played_at < '2026-01-01 00:00:06'",
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        assert_eq!(oldest_kept, 0, "保留的应全是最新记录，最旧的已删除");
    }

    #[tokio::test]
    async fn test_trim_play_history_noop_when_under_max() {
        // 未超上限时不得误删
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        db.add_play_history("/music/a.mp3", 60, true).await.unwrap();

        let mut tx = db.pool.begin().await.unwrap();
        Database::trim_play_history(&mut tx, 100).await.unwrap();
        tx.commit().await.unwrap();

        let remaining: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM play_history")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(remaining, 1, "未超上限时不应删除");
    }

    #[tokio::test]
    async fn test_clear_play_history_resets_counts() {
        // 回归：原先只删 play_history，次数仍留着 → 用户点「清空播放历史」后次数没清。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        db.increment_play_count("/music/a.mp3").await.unwrap();
        db.add_play_history("/music/a.mp3", 180, true)
            .await
            .unwrap();

        db.clear_play_history().await.unwrap();

        assert!(db.get_play_history(None).await.unwrap().is_empty());
        assert!(db.get_play_counts().await.unwrap().is_empty());
        assert_eq!(
            db.get_song_play_count("/music/a.mp3").await.unwrap(),
            0,
            "play_counts.count 应被复位"
        );
        assert!(
            db.get_last_played_song().await.unwrap().is_none(),
            "清空历史后不应再有「上次播放」兜底"
        );
    }
}
