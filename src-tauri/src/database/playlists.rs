use super::*;
use std::collections::HashMap;
use tracing::debug;

/// 歌单名称长度上限（按 Unicode 字符计，足够常见中英文歌单名）。
const PLAYLIST_NAME_MAX_CHARS: usize = 60;

impl Database {
    // ==================== 歌单管理 ====================

    /// 校验并规范化歌单名称：去首尾空白、非空、长度有上限。
    fn normalize_playlist_name(name: &str) -> Result<String, DatabaseError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(DatabaseError::InvalidInput("歌单名称不能为空".to_string()));
        }
        if trimmed.chars().count() > PLAYLIST_NAME_MAX_CHARS {
            return Err(DatabaseError::InvalidInput(format!(
                "歌单名称不能超过 {} 个字符",
                PLAYLIST_NAME_MAX_CHARS
            )));
        }
        Ok(trimmed.to_string())
    }

    /// 创建歌单，返回新歌单摘要（0 首、无封面）。
    pub async fn create_playlist(&self, name: &str) -> Result<PlaylistSummary, DatabaseError> {
        let name = Self::normalize_playlist_name(name)?;
        let id = uuid::Uuid::new_v4().to_string();
        let sort_order: i64 =
            sqlx::query_scalar("SELECT COALESCE(MIN(sort_order), 1) - 1 FROM playlists")
                .fetch_one(&self.pool)
                .await?;
        sqlx::query("INSERT INTO playlists (id, name, sort_order) VALUES (?, ?, ?)")
            .bind(&id)
            .bind(&name)
            .bind(sort_order)
            .execute(&self.pool)
            .await?;
        debug!("Created playlist: {} ({})", name, id);
        Ok(PlaylistSummary {
            id,
            name,
            song_count: 0,
            cover_path: None,
        })
    }

    /// 重命名歌单（同步刷新 updated_at 供列表排序）。
    pub async fn rename_playlist(&self, id: &str, name: &str) -> Result<(), DatabaseError> {
        let name = Self::normalize_playlist_name(name)?;
        let result = sqlx::query(
            "UPDATE playlists SET name = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?",
        )
        .bind(&name)
        .bind(id)
        .execute(&self.pool)
        .await?;
        if result.rows_affected() == 0 {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }
        Ok(())
    }

    /// 删除歌单（playlist_songs 经外键 ON DELETE CASCADE 一并清理）。
    pub async fn delete_playlist(&self, id: &str) -> Result<(), DatabaseError> {
        let result = sqlx::query("DELETE FROM playlists WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        if result.rows_affected() == 0 {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }
        Ok(())
    }

    /// 获取全部歌单摘要（最近更新的在前；含曲目数与封面代表曲目）。
    ///
    /// cover_path 优先取用户自定义的封面曲目（仍在该歌单中时），否则回退到歌单内
    /// position 最小的歌曲路径（前端用该曲封面做歌单封面）。
    /// 计数与封面都只取仍存在于 songs 的行 —— 关联表有外键级联，正常不会出现孤儿，
    /// 这里 JOIN 兜底保证口径与「歌单详情」列表一致。
    pub async fn get_playlists(&self) -> Result<Vec<PlaylistSummary>, DatabaseError> {
        let playlists = sqlx::query_as::<_, PlaylistSummary>(
            r#"
            SELECT
                p.id,
                p.name,
                (SELECT COUNT(*)
                   FROM playlist_songs ps
                   JOIN songs s ON s.path = ps.path
                  WHERE ps.playlist_id = p.id
                    AND NOT EXISTS (
                      SELECT 1 FROM hidden_songs h WHERE h.path = ps.path
                    )) AS song_count,
                COALESCE(
                  (SELECT ps.path
                     FROM playlist_songs ps
                     JOIN songs s ON s.path = ps.path
                    WHERE ps.playlist_id = p.id
                      AND ps.path = p.cover_song_path
                    LIMIT 1),
                  (SELECT ps.path
                     FROM playlist_songs ps
                    WHERE ps.playlist_id = p.id
                    ORDER BY ps.position ASC, ps.added_at ASC, ps.rowid ASC
                    LIMIT 1)
                ) AS cover_path
            FROM playlists p
            ORDER BY p.sort_order ASC, p.updated_at DESC, p.rowid DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(playlists)
    }

    /// 设置 / 重置歌单封面曲目。
    ///
    /// `path` 必须是该歌单内仍存在于曲库的歌曲；传 `None` 恢复默认首曲封面。
    pub async fn set_playlist_cover(
        &self,
        id: &str,
        path: Option<&str>,
    ) -> Result<(), DatabaseError> {
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        if let Some(cover_path) = path {
            let in_playlist: Option<i64> = sqlx::query_scalar(
                "SELECT 1
                   FROM playlist_songs ps
                   JOIN songs s ON s.path = ps.path
                  WHERE ps.playlist_id = ? AND ps.path = ?",
            )
            .bind(id)
            .bind(cover_path)
            .fetch_optional(&self.pool)
            .await?;
            if in_playlist.is_none() {
                return Err(DatabaseError::InvalidInput(
                    "所选封面歌曲不在该歌单中".to_string(),
                ));
            }
        }

        sqlx::query(
            "UPDATE playlists SET cover_song_path = ?, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?",
        )
        .bind(path)
        .bind(id)
        .execute(&self.pool)
        .await?;
        debug!("Updated playlist cover: {} -> {:?}", id, path);
        Ok(())
    }

    /// 获取全部自定义歌手头像映射：artist_key（小写）→ 选用的歌曲路径。
    pub async fn get_artist_covers(&self) -> Result<HashMap<String, String>, DatabaseError> {
        let rows: Vec<(String, String)> =
            sqlx::query_as("SELECT artist_key, song_path FROM artist_covers")
                .fetch_all(&self.pool)
                .await?;
        Ok(rows.into_iter().collect())
    }

    /// 设置 / 重置歌手头像封面。
    ///
    /// `artist_key` 为歌手分组键（统一转小写存储）；`song_path` 必须是曲库中存在的歌曲，
    /// 传 `None` 删除自定义映射、恢复默认头像。
    pub async fn set_artist_cover(
        &self,
        artist_key: &str,
        song_path: Option<&str>,
    ) -> Result<(), DatabaseError> {
        let key = artist_key.trim().to_lowercase();
        if key.is_empty() {
            return Err(DatabaseError::InvalidInput("歌手标识不能为空".to_string()));
        }

        if let Some(cover_path) = song_path {
            let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM songs WHERE path = ?")
                .bind(cover_path)
                .fetch_optional(&self.pool)
                .await?;
            if exists.is_none() {
                return Err(DatabaseError::InvalidInput(
                    "所选封面歌曲不存在于曲库中".to_string(),
                ));
            }
            sqlx::query(
                "INSERT INTO artist_covers (artist_key, song_path) VALUES (?, ?)
                 ON CONFLICT(artist_key) DO UPDATE SET song_path = excluded.song_path",
            )
            .bind(&key)
            .bind(cover_path)
            .execute(&self.pool)
            .await?;
        } else {
            sqlx::query("DELETE FROM artist_covers WHERE artist_key = ?")
                .bind(&key)
                .execute(&self.pool)
                .await?;
        }
        debug!("Updated artist cover: {} -> {:?}", key, song_path);
        Ok(())
    }

    /// 获取歌单内歌曲（按加入顺序 / position 升序）。
    pub async fn get_playlist_songs(&self, playlist_id: &str) -> Result<Vec<Song>, DatabaseError> {
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(playlist_id)
            .fetch_optional(&self.pool)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        let songs = sqlx::query_as::<_, Song>(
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
            FROM playlist_songs ps
            JOIN songs s ON s.path = ps.path
            WHERE ps.playlist_id = ?
            ORDER BY ps.position ASC, ps.added_at ASC, ps.rowid ASC
            "#,
        )
        .bind(playlist_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(songs)
    }

    /// 获取歌单内歌曲路径（可按 playlist_id 限定；None 返回全部歌单去重后的歌曲路径）。
    pub async fn get_playlist_song_paths(
        &self,
        playlist_id: Option<&str>,
    ) -> Result<Vec<String>, DatabaseError> {
        let paths = if let Some(id) = playlist_id {
            sqlx::query_scalar::<_, String>(
                r#"
                SELECT DISTINCT ps.path
                FROM playlist_songs ps
                JOIN playlists p ON p.id = ps.playlist_id
                WHERE ps.playlist_id = ?
                "#,
            )
            .bind(id)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query_scalar::<_, String>("SELECT DISTINCT path FROM playlist_songs")
                .fetch_all(&self.pool)
                .await?
        };
        Ok(paths)
    }

    /// 查询包含指定歌曲的歌单 ID 列表（按歌单最近更新排序），用于「正在播放」定位歌单。
    pub async fn get_playlists_containing_song(
        &self,
        path: &str,
    ) -> Result<Vec<String>, DatabaseError> {
        let ids = sqlx::query_scalar::<_, String>(
            r#"
            SELECT ps.playlist_id
            FROM playlist_songs ps
            JOIN playlists p ON p.id = ps.playlist_id
            WHERE ps.path = ?
            ORDER BY p.updated_at DESC, p.rowid DESC
            "#,
        )
        .bind(path)
        .fetch_all(&self.pool)
        .await?;
        Ok(ids)
    }

    /// 向歌单批量添加歌曲，返回实际新增数。
    ///
    /// - 输入路径去重并保持顺序；
    /// - 仅添加已入库歌曲（EXISTS 守卫，避免触发外键失败）；
    /// - 已在歌单中的歌曲由 `INSERT OR IGNORE` 跳过（(playlist_id, path) 主键）；
    /// - 新歌 position 从当前最大值 +1 递增，保证追加在末尾、原有顺序不变。
    pub async fn add_songs_to_playlist(
        &self,
        playlist_id: &str,
        paths: &[String],
    ) -> Result<usize, DatabaseError> {
        let mut tx = self.pool.begin().await?;

        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(playlist_id)
            .fetch_optional(&mut *tx)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        let max_position: Option<i64> =
            sqlx::query_scalar("SELECT MAX(position) FROM playlist_songs WHERE playlist_id = ?")
                .bind(playlist_id)
                .fetch_one(&mut *tx)
                .await?;
        let mut next_position = max_position.map(|p| p + 1).unwrap_or(0);

        let mut seen = std::collections::HashSet::new();
        let mut added = 0usize;

        for path in paths {
            if !seen.insert(path.as_str()) {
                continue;
            }
            let result = sqlx::query(
                r#"
                INSERT OR IGNORE INTO playlist_songs (playlist_id, path, position)
                SELECT ?1, ?2, ?3
                WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?2)
                "#,
            )
            .bind(playlist_id)
            .bind(path)
            .bind(next_position)
            .execute(&mut *tx)
            .await?;
            if result.rows_affected() > 0 {
                added += 1;
                next_position += 1;
            }
        }

        if added > 0 {
            sqlx::query("UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?")
                .bind(playlist_id)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        debug!("Added {} song(s) to playlist {}", added, playlist_id);
        Ok(added)
    }

    /// 从歌单移除单曲（幂等：歌曲不在歌单时不报错）。
    pub async fn remove_song_from_playlist(
        &self,
        playlist_id: &str,
        path: &str,
    ) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;
        let result = sqlx::query("DELETE FROM playlist_songs WHERE playlist_id = ? AND path = ?")
            .bind(playlist_id)
            .bind(path)
            .execute(&mut *tx)
            .await?;
        if result.rows_affected() > 0 {
            // 被移出的正好是自定义封面曲目时清空指向，避免重新加入后又意外恢复旧封面
            sqlx::query(
                "UPDATE playlists SET cover_song_path = NULL
                  WHERE id = ? AND cover_song_path IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM playlist_songs ps
                       WHERE ps.playlist_id = playlists.id AND ps.path = playlists.cover_song_path
                    )",
            )
            .bind(playlist_id)
            .execute(&mut *tx)
            .await?;
            sqlx::query("UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?")
                .bind(playlist_id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 从歌单批量移除歌曲，返回实际移除数。
    pub async fn remove_songs_from_playlist(
        &self,
        playlist_id: &str,
        paths: &[String],
    ) -> Result<usize, DatabaseError> {
        if paths.is_empty() {
            return Ok(0);
        }
        let mut tx = self.pool.begin().await?;
        let mut removed = 0usize;

        for chunk in paths.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let sql = format!(
                "DELETE FROM playlist_songs WHERE playlist_id = ? AND path IN ({})",
                placeholders
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
            query = query.bind(playlist_id);
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            removed += result.rows_affected() as usize;
        }

        if removed > 0 {
            // 自定义封面曲目被移出时清空指向，下次读取自动回退到首曲封面
            sqlx::query(
                "UPDATE playlists SET cover_song_path = NULL
                  WHERE id = ? AND cover_song_path IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM playlist_songs ps
                       WHERE ps.playlist_id = playlists.id AND ps.path = playlists.cover_song_path
                    )",
            )
            .bind(playlist_id)
            .execute(&mut *tx)
            .await?;
            sqlx::query("UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?")
                .bind(playlist_id)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        debug!("Removed {} song(s) from playlist {}", removed, playlist_id);
        Ok(removed)
    }

    /// 调整歌单内歌曲顺序（拖拽排序）。
    ///
    /// `ordered_paths` 中的歌曲按给定顺序排在最前，未出现在列表里的歌单内歌曲
    /// 按原有顺序追加到末尾 —— 前端只展示了未隐藏歌曲时也不会丢失其余歌曲。
    pub async fn reorder_playlist_songs(
        &self,
        playlist_id: &str,
        ordered_paths: &[String],
    ) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM playlists WHERE id = ?")
            .bind(playlist_id)
            .fetch_optional(&mut *tx)
            .await?;
        if exists.is_none() {
            return Err(DatabaseError::NotFound("歌单不存在或已被删除".to_string()));
        }

        let current: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM playlist_songs WHERE playlist_id = ?
             ORDER BY position ASC, added_at ASC, rowid ASC",
        )
        .bind(playlist_id)
        .fetch_all(&mut *tx)
        .await?;

        let current_set: std::collections::HashSet<&str> =
            current.iter().map(|p| p.as_str()).collect();
        let mut final_order: Vec<String> = Vec::with_capacity(current.len());
        let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
        for path in ordered_paths {
            if current_set.contains(path.as_str()) && seen.insert(path.clone()) {
                final_order.push(path.clone());
            }
        }
        for path in current {
            if seen.insert(path.clone()) {
                final_order.push(path);
            }
        }

        for (index, path) in final_order.iter().enumerate() {
            sqlx::query(
                "UPDATE playlist_songs SET position = ? WHERE playlist_id = ? AND path = ?",
            )
            .bind(index as i64)
            .bind(playlist_id)
            .bind(path)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query(
            "UPDATE playlists SET updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ?",
        )
        .bind(playlist_id)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        debug!("Reordered playlist {}", playlist_id);
        Ok(())
    }

    /// 按给定顺序重排歌单列表（左侧歌单页拖拽排序）。
    pub async fn reorder_playlists(&self, ordered_ids: &[String]) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;
        for (index, id) in ordered_ids.iter().enumerate() {
            sqlx::query("UPDATE playlists SET sort_order = ? WHERE id = ?")
                .bind(index as i64)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 复制歌单（含曲目顺序与自定义封面），返回新歌单摘要。
    pub async fn duplicate_playlist(&self, id: &str) -> Result<PlaylistSummary, DatabaseError> {
        let source: Option<(String, Option<String>)> =
            sqlx::query_as("SELECT name, cover_song_path FROM playlists WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.pool)
                .await?;
        let (source_name, source_cover) =
            source.ok_or_else(|| DatabaseError::NotFound("歌单不存在或已被删除".to_string()))?;

        let paths: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM playlist_songs WHERE playlist_id = ?
             ORDER BY position ASC, added_at ASC, rowid ASC",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await?;

        let suffix = " (副本)";
        let max_base_chars = PLAYLIST_NAME_MAX_CHARS.saturating_sub(suffix.chars().count());
        let base: String = source_name.chars().take(max_base_chars).collect();
        let new_name = format!("{}{}", base.trim_end(), suffix);
        let new_id = uuid::Uuid::new_v4().to_string();

        let mut tx = self.pool.begin().await?;
        let sort_order: i64 =
            sqlx::query_scalar("SELECT COALESCE(MIN(sort_order), 1) - 1 FROM playlists")
                .fetch_one(&mut *tx)
                .await?;
        sqlx::query("INSERT INTO playlists (id, name, sort_order) VALUES (?, ?, ?)")
            .bind(&new_id)
            .bind(&new_name)
            .bind(sort_order)
            .execute(&mut *tx)
            .await?;
        for (index, path) in paths.iter().enumerate() {
            sqlx::query(
                "INSERT OR IGNORE INTO playlist_songs (playlist_id, path, position) VALUES (?, ?, ?)",
            )
            .bind(&new_id)
            .bind(path)
            .bind(index as i64)
            .execute(&mut *tx)
            .await?;
        }
        if let Some(cover) = source_cover {
            if paths.iter().any(|p| p == &cover) {
                sqlx::query("UPDATE playlists SET cover_song_path = ? WHERE id = ?")
                    .bind(&cover)
                    .bind(&new_id)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        tx.commit().await?;

        let summary = sqlx::query_as::<_, PlaylistSummary>(
            r#"
            SELECT
                p.id,
                p.name,
                (SELECT COUNT(*)
                   FROM playlist_songs ps
                   JOIN songs s ON s.path = ps.path
                  WHERE ps.playlist_id = p.id
                    AND NOT EXISTS (
                      SELECT 1 FROM hidden_songs h WHERE h.path = ps.path
                    )) AS song_count,
                COALESCE(
                  (SELECT ps.path
                     FROM playlist_songs ps
                     JOIN songs s ON s.path = ps.path
                    WHERE ps.playlist_id = p.id
                      AND ps.path = p.cover_song_path
                    LIMIT 1),
                  (SELECT ps.path
                     FROM playlist_songs ps
                    WHERE ps.playlist_id = p.id
                    ORDER BY ps.position ASC, ps.added_at ASC, ps.rowid ASC
                    LIMIT 1)
                ) AS cover_path
            FROM playlists p
            WHERE p.id = ?
            "#,
        )
        .bind(&new_id)
        .fetch_one(&self.pool)
        .await?;

        debug!("Duplicated playlist {} -> {} ({})", id, new_name, new_id);
        Ok(summary)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::test_support::{insert_song, setup_db};

    // ===== 歌单管理 =====

    #[tokio::test]
    async fn test_playlists_crud_and_ordering() {
        let (db, _tmp) = setup_db().await;
        assert!(db.get_playlists().await.unwrap().is_empty());

        let p1 = db.create_playlist("  我的跑步歌单  ").await.unwrap();
        assert_eq!(p1.name, "我的跑步歌单", "名称应去除首尾空白");
        assert_eq!(p1.song_count, 0);
        assert!(p1.cover_path.is_none());

        let p2 = db.create_playlist("通勤").await.unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list.len(), 2);
        // 列表排序：sort_order ASC 为主键（新建/复制取 MIN(sort_order)-1，出现在最前）；
        // sort_order 相同时再按 updated_at DESC、rowid DESC 兜底。
        assert_eq!(list[0].id, p2.id);
        assert_eq!(list[1].id, p1.id);

        // 重命名只刷新 updated_at，不改 sort_order；在 sort_order 不同的分组之间不会换位
        db.rename_playlist(&p1.id, "夜跑").await.unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(
            list[0].id, p2.id,
            "重命名不改变 sort_order，不会把 p1 提到 p2 之前"
        );
        assert_eq!(list[1].id, p1.id);
        assert_eq!(list[1].name, "夜跑");

        // 同 sort_order 分组内：updated_at 较新者在前。用固定时间戳消除毫秒级竞争。
        sqlx::query(
            "UPDATE playlists SET sort_order = 0, updated_at = '2026-01-01 00:00:00' WHERE id = ?",
        )
        .bind(&p1.id)
        .execute(&db.pool)
        .await
        .unwrap();
        sqlx::query(
            "UPDATE playlists SET sort_order = 0, updated_at = '2026-01-01 00:00:05' WHERE id = ?",
        )
        .bind(&p2.id)
        .execute(&db.pool)
        .await
        .unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list[0].id, p2.id, "同 sort_order 下 updated_at 较新者在前");
        assert_eq!(list[1].id, p1.id);

        // 手动拖拽排序：reorder_playlists 显式写入 sort_order，列表顺序随之确定
        db.reorder_playlists(&[p1.id.clone(), p2.id.clone()])
            .await
            .unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list[0].id, p1.id);
        assert_eq!(list[1].id, p2.id);

        db.delete_playlist(&p2.id).await.unwrap();
        let list = db.get_playlists().await.unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, p1.id);
    }

    #[tokio::test]
    async fn test_playlist_name_validation_and_missing_targets() {
        let (db, _tmp) = setup_db().await;
        assert!(matches!(
            db.create_playlist("   ").await,
            Err(DatabaseError::InvalidInput(_))
        ));
        let too_long = "长".repeat(PLAYLIST_NAME_MAX_CHARS + 1);
        assert!(matches!(
            db.create_playlist(&too_long).await,
            Err(DatabaseError::InvalidInput(_))
        ));

        let p = db.create_playlist("A").await.unwrap();
        assert!(matches!(
            db.rename_playlist("no-such-id", "B").await,
            Err(DatabaseError::NotFound(_))
        ));
        assert!(matches!(
            db.rename_playlist(&p.id, "   ").await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.delete_playlist("no-such-id").await,
            Err(DatabaseError::NotFound(_))
        ));
        assert!(matches!(
            db.get_playlist_songs("no-such-id").await,
            Err(DatabaseError::NotFound(_))
        ));
        assert!(matches!(
            db.add_songs_to_playlist("no-such-id", &["/music/a.mp3".to_string()])
                .await,
            Err(DatabaseError::NotFound(_))
        ));
        // 空歌单详情为 Ok(空)
        assert!(db.get_playlist_songs(&p.id).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_playlist_songs_add_dedupes_keeps_order_and_removes() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        insert_song(&db, "/music/c.mp3", "C", "X", "Y").await;
        let p = db.create_playlist("歌单").await.unwrap();

        // 重复输入与未入库路径：只新增已入库且不重复的歌曲
        let added = db
            .add_songs_to_playlist(
                &p.id,
                &[
                    "/music/a.mp3".to_string(),
                    "/music/b.mp3".to_string(),
                    "/music/a.mp3".to_string(),
                    "/music/unknown.mp3".to_string(),
                ],
            )
            .await
            .unwrap();
        assert_eq!(added, 2);

        // 再次添加已有歌曲不重复计入
        assert_eq!(
            db.add_songs_to_playlist(&p.id, &["/music/a.mp3".to_string()])
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            db.add_songs_to_playlist(&p.id, &["/music/c.mp3".to_string()])
                .await
                .unwrap(),
            1
        );

        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(
            songs.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(),
            vec!["/music/a.mp3", "/music/b.mp3", "/music/c.mp3"],
            "应按加入顺序（position）排列"
        );

        // 摘要：数量与封面取首曲
        let summary = db
            .get_playlists()
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(summary.song_count, 3);
        assert_eq!(summary.cover_path.as_deref(), Some("/music/a.mp3"));

        // 移除单曲（幂等）
        db.remove_song_from_playlist(&p.id, "/music/a.mp3")
            .await
            .unwrap();
        db.remove_song_from_playlist(&p.id, "/music/a.mp3")
            .await
            .unwrap();
        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(
            songs.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(),
            vec!["/music/b.mp3", "/music/c.mp3"]
        );
        let summary = db
            .get_playlists()
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(summary.cover_path.as_deref(), Some("/music/b.mp3"));

        // 批量移除
        let removed = db
            .remove_songs_from_playlist(
                &p.id,
                &["/music/b.mp3".to_string(), "/music/c.mp3".to_string()],
            )
            .await
            .unwrap();
        assert_eq!(removed, 2);
        assert!(db.get_playlist_songs(&p.id).await.unwrap().is_empty());
        let summary = db
            .get_playlists()
            .await
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(summary.song_count, 0);
        assert!(summary.cover_path.is_none());
    }

    #[tokio::test]
    async fn test_artist_cover_set_reset_validation_and_cascade() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "歌手甲", "专辑A").await;
        insert_song(&db, "/music/b.mp3", "B", "歌手甲", "专辑B").await;
        assert!(db.get_artist_covers().await.unwrap().is_empty());

        // 歌手键去掉首尾空白并转小写后存储
        db.set_artist_cover("  歌手甲 ", Some("/music/b.mp3"))
            .await
            .unwrap();
        let covers = db.get_artist_covers().await.unwrap();
        assert_eq!(
            covers.get("歌手甲").map(String::as_str),
            Some("/music/b.mp3")
        );

        // 重复设置覆盖旧值
        db.set_artist_cover("歌手甲", Some("/music/a.mp3"))
            .await
            .unwrap();
        assert_eq!(
            db.get_artist_covers()
                .await
                .unwrap()
                .get("歌手甲")
                .map(String::as_str),
            Some("/music/a.mp3")
        );

        // 不存在的歌曲 / 空歌手键拒绝
        assert!(matches!(
            db.set_artist_cover("歌手甲", Some("/music/missing.mp3"))
                .await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.set_artist_cover("   ", Some("/music/a.mp3")).await,
            Err(DatabaseError::InvalidInput(_))
        ));

        // 所选歌曲从曲库删除时映射随外键级联清理
        sqlx::query("DELETE FROM songs WHERE path = ?")
            .bind("/music/a.mp3")
            .execute(&db.pool)
            .await
            .unwrap();
        assert!(db.get_artist_covers().await.unwrap().is_empty());

        // 删除映射（恢复默认头像）幂等
        db.set_artist_cover("歌手甲", Some("/music/b.mp3"))
            .await
            .unwrap();
        db.set_artist_cover("歌手甲", None).await.unwrap();
        assert!(db.get_artist_covers().await.unwrap().is_empty());
        db.set_artist_cover("歌手甲", None).await.unwrap();
    }

    #[tokio::test]
    async fn test_playlist_custom_cover_validation_and_fallback() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        insert_song(&db, "/music/c.mp3", "C", "X", "Y").await;
        let p = db.create_playlist("封面测试").await.unwrap();
        db.add_songs_to_playlist(
            &p.id,
            &["/music/a.mp3".to_string(), "/music/b.mp3".to_string()],
        )
        .await
        .unwrap();

        let cover_of = |list: Vec<PlaylistSummary>| {
            list.into_iter()
                .find(|item| item.id == p.id)
                .unwrap()
                .cover_path
        };
        // 默认封面取 position 最小的首曲
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );

        // 选歌单内的歌曲作为封面：摘要封面切换，但歌曲顺序不变
        db.set_playlist_cover(&p.id, Some("/music/b.mp3"))
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/b.mp3")
        );
        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(
            songs.iter().map(|s| s.path.as_str()).collect::<Vec<_>>(),
            vec!["/music/a.mp3", "/music/b.mp3"]
        );

        // 不在歌单中的歌曲 / 不存在的歌单 / 不存在的歌曲均拒绝
        assert!(matches!(
            db.set_playlist_cover(&p.id, Some("/music/c.mp3")).await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.set_playlist_cover(&p.id, Some("/music/unknown.mp3"))
                .await,
            Err(DatabaseError::InvalidInput(_))
        ));
        assert!(matches!(
            db.set_playlist_cover("no-such-id", Some("/music/a.mp3"))
                .await,
            Err(DatabaseError::NotFound(_))
        ));

        // 恢复默认：回到首曲封面
        db.set_playlist_cover(&p.id, None).await.unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );

        // 自定义封面曲目被移出歌单：自动回退首曲封面，并清空旧指向（重新加入不会恢复旧封面）
        db.set_playlist_cover(&p.id, Some("/music/b.mp3"))
            .await
            .unwrap();
        db.remove_song_from_playlist(&p.id, "/music/b.mp3")
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );
        db.add_songs_to_playlist(&p.id, &["/music/b.mp3".to_string()])
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3"),
            "移出封面曲目后旧指向应被清理，重新加入不应恢复旧封面"
        );

        // 批量移出同样清理
        db.set_playlist_cover(&p.id, Some("/music/b.mp3"))
            .await
            .unwrap();
        db.remove_songs_from_playlist(&p.id, &["/music/b.mp3".to_string()])
            .await
            .unwrap();
        assert_eq!(
            cover_of(db.get_playlists().await.unwrap()).as_deref(),
            Some("/music/a.mp3")
        );
    }

    #[tokio::test]
    async fn test_playlist_cascades_on_song_and_playlist_delete() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        let p = db.create_playlist("歌单").await.unwrap();
        db.add_songs_to_playlist(
            &p.id,
            &["/music/a.mp3".to_string(), "/music/b.mp3".to_string()],
        )
        .await
        .unwrap();

        // 删除歌曲记录 → playlist_songs 级联清理，歌单仍在、计数下降（不留孤儿行）
        sqlx::query("DELETE FROM songs WHERE path = ?")
            .bind("/music/a.mp3")
            .execute(&db.pool)
            .await
            .unwrap();
        let songs = db.get_playlist_songs(&p.id).await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, "/music/b.mp3");

        // 删除歌单 → 关联行级联清理
        db.delete_playlist(&p.id).await.unwrap();
        let rows: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM playlist_songs")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(rows, 0, "删除歌单后不应残留关联行");
    }
    #[tokio::test]
    async fn test_get_playlists_containing_song_matches_all_playlists() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        let p1 = db.create_playlist("歌单一").await.unwrap();
        let p2 = db.create_playlist("歌单二").await.unwrap();
        db.add_songs_to_playlist(
            &p1.id,
            &["/music/a.mp3".to_string(), "/music/b.mp3".to_string()],
        )
        .await
        .unwrap();
        db.add_songs_to_playlist(&p2.id, &["/music/b.mp3".to_string()])
            .await
            .unwrap();

        assert_eq!(
            db.get_playlists_containing_song("/music/a.mp3")
                .await
                .unwrap(),
            vec![p1.id.clone()]
        );
        let both = db
            .get_playlists_containing_song("/music/b.mp3")
            .await
            .unwrap();
        assert_eq!(both.len(), 2);
        assert!(both.contains(&p1.id) && both.contains(&p2.id));
        assert!(db
            .get_playlists_containing_song("/music/none.mp3")
            .await
            .unwrap()
            .is_empty());
    }
}
