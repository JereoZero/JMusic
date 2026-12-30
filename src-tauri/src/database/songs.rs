use super::*;

/// `INSERT ... ON CONFLICT(path)` 的更新子句。
///
/// `is_placeholder = true` 表示这次扫描没能解析出元数据（NCM 头部损坏、
/// 文件正在被写入、瞬时 IO 错误等）。此时**只刷新封面与增量扫描字段**，
/// 绝不覆盖已有的标题/歌手/专辑/时长 —— 否则库里正确的元数据会被占位值
/// （「无法播放」「不支持的格式」、时长 0）永久替换，且没有自愈路径。
///
/// 新路径仍然正常插入占位记录，保证文件在列表里可见。
fn upsert_conflict_clause(is_placeholder: bool) -> &'static str {
    if is_placeholder {
        " ON CONFLICT(path) DO UPDATE SET \
         cover = COALESCE(excluded.cover, songs.cover), \
         file_mtime = COALESCE(excluded.file_mtime, songs.file_mtime), \
         file_size = COALESCE(excluded.file_size, songs.file_size), \
         track_number = COALESCE(excluded.track_number, songs.track_number)"
    } else {
        " ON CONFLICT(path) DO UPDATE SET \
         title = excluded.title, \
         artist = excluded.artist, \
         album = excluded.album, \
         album_artist = excluded.album_artist, \
         duration = excluded.duration, \
         cover = COALESCE(excluded.cover, songs.cover), \
         file_mtime = COALESCE(excluded.file_mtime, songs.file_mtime), \
         file_size = COALESCE(excluded.file_size, songs.file_size), \
         track_number = COALESCE(excluded.track_number, songs.track_number)"
    }
}

/// 与 [`upsert_conflict_clause`] 的占位保护相反：用于「某个格式在运行时被关闭/降级」
/// 这种确定性变更，允许把已有正常歌曲明确改写为「不支持格式」占位并清掉旧元数据。
///
/// 仅由扫描编排在确认该扩展名当前不受支持、且库内记录还不是占位时调用；
/// 瞬时解析失败仍走保护策略，避免误伤正常标签。
fn upsert_override_placeholder_conflict_clause() -> &'static str {
    " ON CONFLICT(path) DO UPDATE SET \
     title = excluded.title, \
     artist = excluded.artist, \
     album = excluded.album, \
     album_artist = excluded.album_artist, \
     duration = excluded.duration, \
     cover = excluded.cover, \
     file_mtime = COALESCE(excluded.file_mtime, songs.file_mtime), \
     file_size = COALESCE(excluded.file_size, songs.file_size), \
     track_number = excluded.track_number"
}

impl Database {
    /// 获取所有歌曲（不含封面）
    pub async fn get_songs(&self) -> Result<Vec<Song>, DatabaseError> {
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
                s.created_at,
                s.file_mtime,
                s.track_number
            FROM songs s
            ORDER BY s.created_at DESC, s.rowid DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(songs)
    }

    /// 获取歌曲封面
    pub async fn get_song_cover(&self, path: &str) -> Result<Option<String>, DatabaseError> {
        // 行存在但 cover 为 NULL 时，fetch_optional 仍返回 Some(row)；
        // 必须按 Option<Option<String>> 解码再 flatten，否则会把合法的「无封面」
        // 当成解码错误，导致上层永远走不到同专辑封面回退。
        let cover: Option<Option<String>> =
            sqlx::query_scalar("SELECT cover FROM songs WHERE path = ?")
                .bind(path)
                .fetch_optional(&self.pool)
                .await?;

        Ok(cover.flatten())
    }

    /// 同专辑封面回退：当前歌曲无封面时，复用同一张专辑（归一化专辑名 + 主歌手）
    /// 其他曲目已经提取好的封面 token。
    /// 常见于专辑里只有部分曲目内嵌了封面（如 Live 版 FLAC 有图、MP3 无图）；
    /// 不同歌手的同名专辑绝不互相回退，避免串图。
    pub async fn get_album_cover_fallback(
        &self,
        path: &str,
    ) -> Result<Option<String>, DatabaseError> {
        let current: Option<(String, String, Option<String>, Option<String>)> =
            sqlx::query_as("SELECT album, artist, album_artist, cover FROM songs WHERE path = ?")
                .bind(path)
                .fetch_optional(&self.pool)
                .await?;
        let Some((current_album, current_artist, current_album_artist, current_cover)) = current
        else {
            return Ok(None);
        };
        if current_cover
            .as_deref()
            .is_some_and(|cover| !cover.trim().is_empty())
        {
            return Ok(None);
        }
        let Some(current_key) = crate::album_identity::album_identity_key(
            Some(&current_album),
            Some(&current_artist),
            current_album_artist.as_deref(),
        ) else {
            return Ok(None);
        };
        type CandidateRow = (String, String, String, String, Option<String>);
        // 快路径：原始 album 字符串完全一致。绝大多数歌曲走这里，避免每次都扫全库封面。
        let exact_candidates: Vec<CandidateRow> = sqlx::query_as::<_, CandidateRow>(
            "SELECT other.path, other.cover, other.album, other.artist, other.album_artist
             FROM songs other
             WHERE other.album = ?
               AND other.album != ''
               AND other.path != ?
               AND other.cover IS NOT NULL
               AND other.cover != ''
             ORDER BY (other.artist = ?) DESC, other.rowid ASC",
        )
        .bind(&current_album)
        .bind(path)
        .bind(&current_artist)
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .filter_map(|(other_path, cover, album, artist, album_artist)| {
            let key = crate::album_identity::album_identity_key(
                Some(&album),
                Some(&artist),
                album_artist.as_deref(),
            )?;
            (key == current_key).then_some((other_path, cover, album, artist, album_artist))
        })
        .collect();
        if let Some(cover) = crate::album_identity::pick_album_cover_candidate(
            path,
            &current_artist,
            &exact_candidates,
        ) {
            return Ok(Some(cover));
        }

        // 慢路径：前端/身份规则会归一并列（全角标点、大小写、空格、版本后缀）的专辑，
        // 原始 album 字符串可能不同；仍按归一化专辑身份键匹配，不能漏掉回退。
        let all_candidates: Vec<CandidateRow> = sqlx::query_as::<_, CandidateRow>(
            "SELECT other.path, other.cover, other.album, other.artist, other.album_artist
             FROM songs other
             WHERE other.album != ''
               AND other.path != ?
               AND other.cover IS NOT NULL
               AND other.cover != ''
             ORDER BY other.rowid ASC",
        )
        .bind(path)
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .filter_map(|(other_path, cover, album, artist, album_artist)| {
            let key = crate::album_identity::album_identity_key(
                Some(&album),
                Some(&artist),
                album_artist.as_deref(),
            )?;
            (key == current_key).then_some((other_path, cover, album, artist, album_artist))
        })
        .collect();
        Ok(crate::album_identity::pick_album_cover_candidate(
            path,
            &current_artist,
            &all_candidates,
        ))
    }

    /// 批量获取歌曲封面（单次 IN 查询替代 N 次 get_song_cover）
    /// 返回的 HashMap 包含 paths 中所有路径：DB 有记录则映射到 cover（可能为 None），DB 无记录则不包含该 key
    pub async fn get_song_covers_batch(
        &self,
        paths: &[String],
    ) -> Result<std::collections::HashMap<String, Option<String>>, DatabaseError> {
        if paths.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        // SQLite 默认参数上限 999，MAX_BATCH_SIZE=100 远低于此
        let placeholders = (0..paths.len()).map(|_| "?").collect::<Vec<_>>().join(",");
        let sql = format!(
            "SELECT path, cover FROM songs WHERE path IN ({})",
            placeholders
        );
        let mut query = sqlx::query_as::<_, (String, Option<String>)>(sqlx::AssertSqlSafe(sql));
        for path in paths {
            query = query.bind(path);
        }
        let rows = query.fetch_all(&self.pool).await?;
        Ok(rows.into_iter().collect())
    }

    /// 更新歌曲封面
    pub async fn update_song_cover(&self, path: &str, cover: &str) -> Result<(), DatabaseError> {
        sqlx::query("UPDATE songs SET cover = ? WHERE path = ?")
            .bind(cover)
            .bind(path)
            .execute(&self.pool)
            .await?;

        Ok(())
    }

    /// 批量更新封面 token（fallback 提取到同目录封面后一次性写回）。
    pub async fn update_song_covers_batch(
        &self,
        covers: &[(String, String)],
    ) -> Result<(), DatabaseError> {
        if covers.is_empty() {
            return Ok(());
        }
        let mut tx = self.pool.begin().await?;
        for (path, cover) in covers {
            sqlx::query("UPDATE songs SET cover = ? WHERE path = ?")
                .bind(cover)
                .bind(path)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 批量清空指定歌曲的封面 token（资料目录封面被外部删除时，让运行时重新从音频/目录提取）。
    pub async fn clear_song_covers_batch(&self, paths: &[String]) -> Result<(), DatabaseError> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut tx = self.pool.begin().await?;
        for path in paths {
            sqlx::query("UPDATE songs SET cover = NULL WHERE path = ?")
                .bind(path)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// 当前库中所有已落盘的封面 token（供孤儿封面清理使用）。
    pub async fn get_all_cover_tokens(&self) -> Result<Vec<String>, DatabaseError> {
        let tokens =
            sqlx::query_scalar::<_, String>("SELECT cover FROM songs WHERE cover LIKE 'file:%'")
                .fetch_all(&self.pool)
                .await?;
        Ok(tokens)
    }

    /// 当前库中每首歌的路径与封面 token（供持久化资料目录同步使用）。
    pub async fn get_all_song_cover_pairs(
        &self,
    ) -> Result<Vec<(String, Option<String>)>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, Option<String>)>("SELECT path, cover FROM songs")
            .fetch_all(&self.pool)
            .await?;
        Ok(rows)
    }

    /// 获取喜欢的歌曲路径
    pub async fn get_liked_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>("SELECT path FROM liked_songs")
            .fetch_all(&self.pool)
            .await?;

        Ok(paths)
    }

    /// 获取喜欢的歌曲（通过 JOIN 查询）
    pub async fn get_liked_songs(&self) -> Result<Vec<Song>, DatabaseError> {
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
                s.created_at,
                s.file_mtime,
                s.track_number
            FROM songs s
            INNER JOIN liked_songs l ON s.path = l.path
            ORDER BY s.title
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(songs)
    }

    /// 切换喜欢状态
    ///
    /// liked_songs.path 有外键指向 songs(path)（ON DELETE CASCADE），
    /// 且连接启用了 `foreign_keys(true)`。直接 INSERT 一个不在 songs 中的路径
    /// 会抛 `FOREIGN KEY constraint failed`。因此用 EXISTS 子查询把「歌曲必须已入库」
    /// 这一条件交给 SQL 原子处理：未入库时插入 0 行（静默忽略）而非报错。
    pub async fn toggle_like(&self, path: &str, liked: bool) -> Result<(), DatabaseError> {
        if liked {
            sqlx::query(
                r#"
                INSERT OR IGNORE INTO liked_songs (path)
                SELECT ? WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)
                "#,
            )
            .bind(path)
            .bind(path)
            .execute(&self.pool)
            .await?;
        } else {
            sqlx::query("DELETE FROM liked_songs WHERE path = ?")
                .bind(path)
                .execute(&self.pool)
                .await?;
        }

        Ok(())
    }

    /// 清空所有喜欢
    pub async fn clear_liked_songs(&self) -> Result<usize, DatabaseError> {
        let result = sqlx::query("DELETE FROM liked_songs")
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() as usize)
    }

    /// 插入或更新歌曲 - 返回 (成功数, 失败数)
    /// 使用 QueryBuilder 分批批量插入，避免 N+1 逐条写入
    ///
    /// 按 `&[Song]` 接收而非 `Vec<Song>`：调用方（扫描落库）需要把 `ScanResult`
    /// 原样返回给前端展示「发现/更新 N 首」，若按值接收就必须 `mem::take` 搬空
    /// Vec（前端会看到 0 首）或整体 clone（Song 含 base64 封面，可达 MB 级）。
    pub async fn upsert_songs(&self, songs: &[Song]) -> Result<(usize, usize), DatabaseError> {
        self.upsert_songs_with_placeholder_policy(songs, false)
            .await
    }

    /// 把已有歌曲明确改写为「不支持格式」占位（供运行时关闭某格式后重扫降级使用）。
    ///
    /// 与 [`Self::upsert_songs`] 的占位保护不同：占位记录会覆盖旧标题/歌手/专辑/时长，
    /// 并清空封面与曲目号；调用方必须只在格式确实不再受支持时传入这些路径。
    pub async fn upsert_songs_as_unsupported_placeholders(
        &self,
        songs: &[Song],
    ) -> Result<(usize, usize), DatabaseError> {
        self.upsert_songs_with_placeholder_policy(songs, true).await
    }

    async fn upsert_songs_with_placeholder_policy(
        &self,
        songs: &[Song],
        overwrite_existing_placeholders: bool,
    ) -> Result<(usize, usize), DatabaseError> {
        if songs.is_empty() {
            return Ok((0, 0));
        }

        let total = songs.len();
        let mut count = 0usize;
        let mut errors = 0usize;

        // 分批处理：每批 100 首（8 列 × 100 = 800 变量，远低于 SQLite SQLITE_MAX_VARIABLE_NUMBER 限制）
        for chunk in songs.chunks(100) {
            let mut tx = self.pool.begin().await?;
            let mut batch_ok = true;
            // 本批累计数：**只有事务提交成功才计入总数**。
            // 直接累加到 count 会让「前一组成功、后一组失败」的批次在回滚后
            // 被逐条重插时再累加一次，导致返回的入库数虚高（影响 ScanSummary）。
            let mut chunk_count = 0usize;

            // 占位记录与非占位记录走不同的冲突更新策略（见 upsert_conflict_clause）
            for is_placeholder in [false, true] {
                let group: Vec<&Song> = chunk
                    .iter()
                    .filter(|song| song.is_placeholder == is_placeholder)
                    .collect();
                if group.is_empty() {
                    continue;
                }

                let mut query_builder = sqlx::QueryBuilder::new(
                    "INSERT INTO songs (id, title, artist, album, album_artist, duration, path, cover, file_mtime, file_size, track_number) ",
                );
                query_builder.push_values(group, |mut b, song| {
                    b.push_bind(&song.id)
                        .push_bind(&song.title)
                        .push_bind(&song.artist)
                        .push_bind(&song.album)
                        .push_bind(&song.album_artist)
                        .push_bind(song.duration)
                        .push_bind(&song.path)
                        .push_bind(&song.cover)
                        .push_bind(song.file_mtime)
                        .push_bind(song.file_size)
                        .push_bind(song.track_number);
                });
                query_builder.push(if is_placeholder && overwrite_existing_placeholders {
                    upsert_override_placeholder_conflict_clause()
                } else {
                    upsert_conflict_clause(is_placeholder)
                });

                match query_builder.build().execute(&mut *tx).await {
                    Ok(result) => chunk_count += result.rows_affected() as usize,
                    Err(e) => {
                        error!("Batch upsert failed ({} songs): {}", chunk.len(), e);
                        batch_ok = false;
                        break;
                    }
                }
            }

            if batch_ok {
                tx.commit().await?;
                count += chunk_count;
                continue;
            }

            // 回退到逐条插入以保证部分成功。前几组的计数已随事务回滚作废，重新统计。
            chunk_count = 0;
            if let Err(rb_err) = tx.rollback().await {
                warn!(
                    "Failed to rollback transaction after batch upsert failure: {}",
                    rb_err
                );
            }
            for song in chunk {
                let sql = format!(
                    r#"INSERT INTO songs (id, title, artist, album, album_artist, duration, path, cover, file_mtime, file_size, track_number)
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11){}"#,
                    if song.is_placeholder && overwrite_existing_placeholders {
                        upsert_override_placeholder_conflict_clause()
                    } else {
                        upsert_conflict_clause(song.is_placeholder)
                    }
                );
                match sqlx::query(sqlx::AssertSqlSafe(sql))
                    .bind(&song.id)
                    .bind(&song.title)
                    .bind(&song.artist)
                    .bind(&song.album)
                    .bind(&song.album_artist)
                    .bind(song.duration)
                    .bind(&song.path)
                    .bind(&song.cover)
                    .bind(song.file_mtime)
                    .bind(song.file_size)
                    .bind(song.track_number)
                    .execute(&self.pool)
                    .await
                {
                    Ok(_) => chunk_count += 1,
                    Err(e) => {
                        errors += 1;
                        error!(
                            "Failed to insert song {:?}: {}",
                            std::path::Path::new(&song.path).file_name(),
                            e
                        );
                    }
                }
            }
            count += chunk_count;
        }

        info!(
            "Inserted/Updated {} songs (total {}), {} errors",
            count, total, errors
        );

        Ok((count, errors))
    }

    /// 获取所有歌曲的 file_mtime 与 file_size，用于增量扫描。
    ///
    /// 返回 `path -> (mtime, size)`；两者都参与「文件是否变更」的判定：
    /// 仅比 mtime 会在 cp -p / rsync -t / 恢复备份等「内容变但 mtime 不变」的场景漏判；
    /// 但按 #230 策略，mtime 与 size 同时不变的内容改写仍会被跳过（不做内容哈希/抽查）。
    pub async fn get_all_song_mtimes(
        &self,
    ) -> Result<std::collections::HashMap<String, (i64, Option<i64>)>, DatabaseError> {
        let rows = sqlx::query_as::<_, (String, Option<i64>, Option<i64>)>(
            "SELECT path, file_mtime, file_size FROM songs WHERE file_mtime IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?;

        let map = rows
            .into_iter()
            .filter_map(|(path, mtime, size)| mtime.map(|m| (path, (m, size))))
            .collect();
        Ok(map)
    }

    /// 获取历史扫描生成的「不支持格式」占位歌曲路径。
    ///
    /// 当某个格式在新版本/Pro 构建中变成可扫描格式时，扫描编排会据此
    /// 绕过 mtime+size 增量跳过并移除其历史自动隐藏状态，让旧占位记录恢复为正常歌曲。
    pub async fn get_unsupported_placeholder_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>(
            "SELECT path FROM songs WHERE artist = ? AND album = ?",
        )
        .bind(crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST)
        .bind(crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM)
        .fetch_all(&self.pool)
        .await?;
        Ok(paths)
    }

    /// 从给定路径中筛出「不支持格式」占位歌曲（`artist/album` 为固定占位文案）。
    ///
    /// 与 `is_placeholder` 列不同：这里只识别无法播放的不支持格式占位，
    /// 可播放但元数据提取失败（`Unknown Artist / Unknown Album`、`is_placeholder=true`）
    /// 的歌曲不会被返回，仍允许走封面回退。
    pub async fn get_unsupported_placeholder_paths_in(
        &self,
        paths: &[String],
    ) -> Result<std::collections::HashSet<String>, DatabaseError> {
        if paths.is_empty() {
            return Ok(std::collections::HashSet::new());
        }
        // SQLite 默认参数上限 999，调用方批量上限 100，这里再为占位文案留 2 个参数。
        let placeholders = vec!["?"; paths.len()].join(",");
        let sql = format!(
            "SELECT path FROM songs WHERE path IN ({placeholders}) AND artist = ? AND album = ?"
        );
        let mut query = sqlx::query_scalar::<_, String>(sqlx::AssertSqlSafe(sql));
        for path in paths {
            query = query.bind(path);
        }
        query = query
            .bind(crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST)
            .bind(crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM);
        let rows = query.fetch_all(&self.pool).await?;
        Ok(rows.into_iter().collect())
    }

    /// 获取库中**全部**歌曲路径。
    ///
    /// 与 [`Self::get_all_song_mtimes`] 的区别：那个带 `WHERE file_mtime IS NOT NULL`
    /// 且返回 mtime/size，供增量扫描比对用；本函数返回无过滤的完整路径集。
    ///
    /// 用途：缩略图回收需要「当前曲库的全部路径」作为有效集。
    /// 复用 mtime 版本会把 `file_mtime IS NULL` 的歌曲（旧版本升级、或 stat 失败的历史
    /// 记录）误判为「不在曲库」，导致其缩略图被当作孤儿删除。
    pub async fn get_all_song_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>("SELECT path FROM songs")
            .fetch_all(&self.pool)
            .await?;
        Ok(paths)
    }
}

#[cfg(test)]
mod tests {
    use crate::database::test_support::{make_song, setup_db};

    #[tokio::test]
    async fn test_get_songs_empty() {
        let (db, _tmp) = setup_db().await;
        let songs = db.get_songs().await.expect("get_songs failed");
        assert!(songs.is_empty(), "空库应返回空 Vec");
    }

    #[tokio::test]
    async fn test_upsert_and_get_songs() {
        let (db, _tmp) = setup_db().await;
        let song = make_song("/music/a.mp3", "SongA");
        let (success, errors) = db
            .upsert_songs(std::slice::from_ref(&song))
            .await
            .expect("upsert failed");
        assert_eq!(success, 1);
        assert_eq!(errors, 0);

        let songs = db.get_songs().await.expect("get_songs failed");
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, "/music/a.mp3");
        assert_eq!(songs[0].title, "SongA");
    }

    #[tokio::test]
    async fn test_upsert_songs_conflict_update() {
        // 同 path 不同 title 应触发 ON CONFLICT(path) DO UPDATE
        let (db, _tmp) = setup_db().await;
        let s1 = make_song("/music/dup.mp3", "OldTitle");
        db.upsert_songs(&[s1]).await.unwrap();

        let mut s2 = make_song("/music/dup.mp3", "NewTitle");
        s2.artist = "NewArtist".to_string();
        db.upsert_songs(&[s2]).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1, "同 path 应去重");
        assert_eq!(songs[0].title, "NewTitle");
        assert_eq!(songs[0].artist, "NewArtist");
    }

    #[tokio::test]
    async fn test_upsert_placeholder_does_not_overwrite_real_metadata() {
        // 回归 #5：NCM 解析失败时写入的占位记录不得覆盖库里已有的正确元数据。
        // 否则一次失败的扫描（头部损坏 / 文件正被写入 / 瞬时 IO 错误）会把
        // 歌手、专辑、时长永久替换成「无法播放 / 不支持的格式 / 0」。
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/a.ncm", "真实标题")])
            .await
            .unwrap();

        let mut placeholder = make_song("/music/a.ncm", "a [网易云加密格式]");
        placeholder.artist = "无法播放".to_string();
        placeholder.album = "不支持的格式".to_string();
        placeholder.duration = 0.0;
        placeholder.is_placeholder = true;
        db.upsert_songs(&[placeholder]).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "真实标题", "占位记录不得覆盖正确标题");
        assert_eq!(songs[0].artist, "TestArtist", "占位记录不得覆盖正确歌手");
        assert_eq!(songs[0].album, "TestAlbum", "占位记录不得覆盖正确专辑");
        assert_eq!(songs[0].duration, 180.0, "占位记录不得把时长清零");
    }

    #[tokio::test]
    async fn test_upsert_unsupported_placeholder_overrides_existing_song() {
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/a.mka", "Real MKA");
        song.artist = "Real Artist".to_string();
        song.album = "Real Album".to_string();
        song.album_artist = Some("Real AlbumArtist".to_string());
        song.track_number = Some(3);
        song.cover = Some("cover-token".to_string());
        db.upsert_songs(&[song]).await.unwrap();

        let mut placeholder = make_song("/music/a.mka", "a [MKA格式]");
        placeholder.artist = crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST.to_string();
        placeholder.album = crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM.to_string();
        placeholder.album_artist = None;
        placeholder.track_number = None;
        placeholder.duration = 0.0;
        placeholder.cover = None;
        placeholder.is_placeholder = true;
        let (success, errors) = db
            .upsert_songs_as_unsupported_placeholders(&[placeholder])
            .await
            .unwrap();
        assert_eq!((success, errors), (1, 0));

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "a [MKA格式]");
        assert_eq!(songs[0].artist, "无法播放");
        assert_eq!(songs[0].album, "不支持的格式");
        assert_eq!(songs[0].duration, 0.0);
        assert_eq!(songs[0].album_artist, None);
        assert_eq!(songs[0].track_number, None);
        assert_eq!(db.get_song_cover("/music/a.mka").await.unwrap(), None);
    }

    #[tokio::test]
    async fn test_get_unsupported_placeholder_paths_in_excludes_usable_metadata_failure() {
        let (db, _tmp) = setup_db().await;

        let mut unsupported = make_song("/music/broken.mflac", "broken [QQ音乐无损加密]");
        unsupported.artist = crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST.to_string();
        unsupported.album = crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM.to_string();
        unsupported.is_placeholder = true;

        // 可播放但元数据提取失败：同样是 is_placeholder，但文案不是不支持格式占位，
        // 必须保留在封面回退范围内。
        let mut metadata_failure = make_song("/music/tagless.mp3", "tagless");
        metadata_failure.artist = "Unknown Artist".to_string();
        metadata_failure.album = "Unknown Album".to_string();
        metadata_failure.is_placeholder = true;

        let normal = make_song("/music/normal.mp3", "normal");
        db.upsert_songs(&[unsupported, metadata_failure, normal])
            .await
            .unwrap();

        let paths = vec![
            "/music/broken.mflac".to_string(),
            "/music/tagless.mp3".to_string(),
            "/music/normal.mp3".to_string(),
            "/music/not-in-db.mp3".to_string(),
        ];
        let filtered = db
            .get_unsupported_placeholder_paths_in(&paths)
            .await
            .unwrap();
        assert_eq!(
            filtered,
            std::collections::HashSet::from(["/music/broken.mflac".to_string()])
        );
        assert!(db
            .get_unsupported_placeholder_paths_in(&[])
            .await
            .unwrap()
            .is_empty());
    }

    #[tokio::test]
    async fn test_upsert_placeholder_inserts_new_row() {
        // 新路径的占位记录仍应入库，保证文件在列表里可见
        let (db, _tmp) = setup_db().await;
        let mut placeholder = make_song("/music/new.ncm", "new [网易云加密格式]");
        placeholder.artist = "无法播放".to_string();
        placeholder.album = "不支持的格式".to_string();
        placeholder.is_placeholder = true;

        db.upsert_songs(&[placeholder]).await.unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1, "新路径的占位记录必须入库");
        assert_eq!(songs[0].title, "new [网易云加密格式]");
    }

    #[tokio::test]
    async fn test_upsert_real_metadata_replaces_placeholder() {
        // 解析成功后应覆盖旧占位值（自愈路径）
        let (db, _tmp) = setup_db().await;
        let mut placeholder = make_song("/music/b.ncm", "b [网易云加密格式]");
        placeholder.artist = "无法播放".to_string();
        placeholder.album = "不支持的格式".to_string();
        placeholder.is_placeholder = true;
        db.upsert_songs(&[placeholder]).await.unwrap();

        db.upsert_songs(&[make_song("/music/b.ncm", "解析成功")])
            .await
            .unwrap();

        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "解析成功");
        assert_eq!(songs[0].artist, "TestArtist");
    }

    #[tokio::test]
    async fn test_upsert_songs_fallback_counts_once() {
        // 回归：占位组批量失败时，先前已计入的非占位组会随事务回滚，
        // 旧的累加方式在逐条重插后还会再加一次 —— 返回的入库数虚高，
        // 直接让 ScanSummary 的「成功入库 N 首」失真。
        let (db, _tmp) = setup_db().await;

        let real = make_song("/music/real.mp3", "Real"); // 非占位组，先执行成功
        let mut ph1 = make_song("/music/p1.ncm", "P1");
        ph1.is_placeholder = true;
        let mut ph2 = make_song("/music/p2.ncm", "P2");
        ph2.is_placeholder = true;
        ph2.id = ph1.id.clone(); // 主键冲突 → 占位组整批失败，触发逐条回退

        let (success, errors) = db.upsert_songs(&[real, ph1, ph2]).await.unwrap();

        assert_eq!(success, 2, "实际入库 real + ph1，返回值不得重复计数");
        assert_eq!(errors, 1, "ph2 主键冲突应计入 errors");
        assert_eq!(db.get_songs().await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn test_cover_token_queries() {
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/cover.mp3", "Cover");
        song.cover = Some("file:new.jpg".to_string());
        db.upsert_songs(&[song]).await.unwrap();

        assert_eq!(
            db.get_all_cover_tokens().await.unwrap(),
            vec!["file:new.jpg"]
        );

        db.update_song_covers_batch(&[(
            "/music/cover.mp3".to_string(),
            "file:batch.jpg".to_string(),
        )])
        .await
        .unwrap();
        assert_eq!(
            db.get_all_cover_tokens().await.unwrap(),
            vec!["file:batch.jpg"]
        );
    }

    #[tokio::test]
    async fn test_album_cover_fallback_reuses_same_album_cover() {
        let (db, _tmp) = setup_db().await;
        let mut with_cover = make_song("/music/live.flac", "Live");
        with_cover.album = "同一张专辑".to_string();
        with_cover.album_artist = Some("同一歌手".to_string());
        with_cover.cover = Some("file:shared.jpg".to_string());
        let mut without_cover = make_song("/music/studio.mp3", "Studio");
        without_cover.album = "同一张专辑".to_string();
        without_cover.album_artist = Some("同一歌手".to_string());
        without_cover.cover = None;
        db.upsert_songs(&[with_cover, without_cover]).await.unwrap();

        assert_eq!(
            db.get_album_cover_fallback("/music/studio.mp3")
                .await
                .unwrap(),
            Some("file:shared.jpg".to_string())
        );
        assert_eq!(
            db.get_album_cover_fallback("/music/live.flac")
                .await
                .unwrap(),
            None,
            "已有封面的歌曲不应再回退到其他曲目"
        );
    }

    #[tokio::test]
    async fn test_album_cover_fallback_does_not_cross_same_name_different_artist() {
        let (db, _tmp) = setup_db().await;
        let mut jay = make_song("/music/jay.mp3", "Jay");
        jay.artist = "周杰伦".to_string();
        jay.album = "同名专辑".to_string();
        jay.cover = Some("file:jay.jpg".to_string());
        let mut jj = make_song("/music/jj.mp3", "JJ");
        jj.artist = "林俊杰".to_string();
        jj.album = "同名专辑".to_string();
        jj.cover = None;
        db.upsert_songs(&[jay, jj]).await.unwrap();

        assert_eq!(
            db.get_album_cover_fallback("/music/jj.mp3").await.unwrap(),
            None,
            "不同主歌手的同名专辑不得互相复用封面"
        );
    }

    #[tokio::test]
    async fn test_album_cover_fallback_matches_collaboration_primary_artist() {
        let (db, _tmp) = setup_db().await;
        let mut solo = make_song("/music/solo.mp3", "Solo");
        solo.artist = "周杰伦".to_string();
        solo.album = "同名专辑".to_string();
        solo.cover = Some("file:jay.jpg".to_string());
        let mut feat = make_song("/music/feat.mp3", "Feat");
        feat.artist = "周杰伦 feat. 费玉清".to_string();
        feat.album = "同名专辑".to_string();
        feat.cover = None;
        db.upsert_songs(&[solo, feat]).await.unwrap();

        assert_eq!(
            db.get_album_cover_fallback("/music/feat.mp3")
                .await
                .unwrap(),
            Some("file:jay.jpg".to_string()),
            "合作曲与同专辑独唱曲主歌手相同时应复用封面"
        );
    }

    #[tokio::test]
    async fn test_album_cover_fallback_matches_normalized_album_name() {
        let (db, _tmp) = setup_db().await;
        let mut covered = make_song("/music/deluxe.mp3", "Deluxe");
        covered.artist = "周杰伦".to_string();
        covered.album = "哎呦，不错哦（豪华版）".to_string();
        covered.cover = Some("file:jay.jpg".to_string());
        let mut missing = make_song("/music/plain.mp3", "Plain");
        missing.artist = "周杰伦".to_string();
        missing.album = "哎呦,不错哦".to_string();
        missing.cover = None;
        db.upsert_songs(&[covered, missing]).await.unwrap();

        assert_eq!(
            db.get_album_cover_fallback("/music/plain.mp3")
                .await
                .unwrap(),
            Some("file:jay.jpg".to_string()),
            "全角标点/版本后缀归一等价的同归属专辑也必须命中回退"
        );
    }

    #[tokio::test]
    async fn test_clear_song_covers_batch_sets_null() {
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/clear-cover.mp3", "Song");
        song.cover = Some("file:old.jpg".to_string());
        db.upsert_songs(&[song]).await.unwrap();
        assert_eq!(
            db.get_song_cover("/music/clear-cover.mp3").await.unwrap(),
            Some("file:old.jpg".to_string())
        );

        db.clear_song_covers_batch(&["/music/clear-cover.mp3".to_string()])
            .await
            .unwrap();
        assert_eq!(
            db.get_song_cover("/music/clear-cover.mp3").await.unwrap(),
            None
        );
    }

    #[tokio::test]
    async fn test_get_song_cover_treats_null_cover_as_none() {
        let (db, _tmp) = setup_db().await;
        let mut song = make_song("/music/no-cover.mp3", "No Cover");
        song.cover = None;
        db.upsert_songs(&[song]).await.unwrap();

        // 回归：歌曲行存在而 cover 为 NULL 时必须返回 Ok(None)，
        // 不能因 Option 解码失败阻断后续的提取/同专辑封面回退。
        assert_eq!(
            db.get_song_cover("/music/no-cover.mp3").await.unwrap(),
            None
        );
        assert_eq!(db.get_song_cover("/music/missing.mp3").await.unwrap(), None);
    }

    #[tokio::test]
    async fn test_toggle_like() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[make_song("/music/like.mp3", "Liked")])
            .await
            .unwrap();

        // 点赞
        db.toggle_like("/music/like.mp3", true).await.unwrap();
        let liked = db.get_liked_songs().await.unwrap();
        assert_eq!(liked.len(), 1);
        assert_eq!(liked[0].path, "/music/like.mp3");

        // 取消点赞
        db.toggle_like("/music/like.mp3", false).await.unwrap();
        let liked = db.get_liked_songs().await.unwrap();
        assert!(liked.is_empty(), "取消后应无喜欢歌曲");
    }

    // ===== 外键约束回归测试：播放/喜欢未入库文件时不应抛 FOREIGN KEY constraint failed =====

    #[tokio::test]
    async fn test_toggle_like_unknown_song_ignored() {
        let (db, _tmp) = setup_db().await;
        // 路径不在 songs 表中（如尚未扫描入库的文件）→ 不应报错，且不写入
        db.toggle_like("/music/not_scanned.mp3", true)
            .await
            .expect("未入库歌曲点赞不应触发外键错误");
        assert!(db.get_liked_paths().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_clear_liked_songs() {
        let (db, _tmp) = setup_db().await;
        db.upsert_songs(&[
            make_song("/music/a.mp3", "A"),
            make_song("/music/b.mp3", "B"),
        ])
        .await
        .unwrap();
        db.toggle_like("/music/a.mp3", true).await.unwrap();
        db.toggle_like("/music/b.mp3", true).await.unwrap();

        let removed = db.clear_liked_songs().await.unwrap();
        assert_eq!(removed, 2);
        let liked = db.get_liked_songs().await.unwrap();
        assert!(liked.is_empty());
    }
}
