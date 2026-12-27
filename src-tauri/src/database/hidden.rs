use super::*;

impl Database {
    /// 隐藏歌曲
    ///
    /// - `is_auto = true`（扫描时自动隐藏加密歌曲）：**跳过**用户手动取消过隐藏的路径
    ///   （见 [`unhidden_overrides`]），且只对已入库歌曲生效
    /// - `is_auto = false`（用户在 UI 主动隐藏）：表达最新意愿，同时清除该路径的
    ///   「取消隐藏」标记，之后扫描不会再自动隐藏它
    pub async fn hide_song(&self, path: &str, is_auto: bool) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        if is_auto {
            // EXISTS 守卫：hidden_songs 对 songs 没有外键，不守时会把未入库路径写进来，
            // 导致 get_hidden_count 与 get_hidden_songs（INNER JOIN）口径不一致。
            sqlx::query(
                r#"
                INSERT OR IGNORE INTO hidden_songs (path)
                SELECT ?1
                WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?1)
                  AND NOT EXISTS (SELECT 1 FROM unhidden_overrides WHERE path = ?1)
                "#,
            )
            .bind(path)
            .execute(&mut *tx)
            .await?;
        } else {
            sqlx::query("DELETE FROM unhidden_overrides WHERE path = ?")
                .bind(path)
                .execute(&mut *tx)
                .await?;

            // INSERT ... SELECT ... WHERE：同样守卫「歌曲必须已入库」
            sqlx::query(
                r#"
                INSERT OR REPLACE INTO hidden_songs (path)
                SELECT ?1 WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?1)
                "#,
            )
            .bind(path)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        debug!("Song hidden (auto: {})", is_auto);
        Ok(())
    }

    /// 取消隐藏歌曲
    ///
    /// 除了删除 hidden_songs 的记录，还会写入 [`unhidden_overrides`] ——
    /// 否则下次扫描的自动隐藏会把用户的取消操作静默撤销。
    pub async fn unhide_song(&self, path: &str) -> Result<(), DatabaseError> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM hidden_songs WHERE path = ?")
            .bind(path)
            .execute(&mut *tx)
            .await?;

        // EXISTS 守卫：unhidden_overrides 有外键指向 songs(path)，未入库路径会触发
        // FOREIGN KEY constraint failed
        sqlx::query(
            "INSERT OR IGNORE INTO unhidden_overrides (path) \
             SELECT ? WHERE EXISTS (SELECT 1 FROM songs WHERE path = ?)",
        )
        .bind(path)
        .bind(path)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        debug!("Song unhidden");
        Ok(())
    }

    /// 检查歌曲是否被隐藏
    /// 仅测试用：生产代码前端无入口（隐藏状态整表存前端 store），
    /// 测试用它验证 EXISTS 过滤与 [`Self::get_hidden_paths`] 口径一致
    #[cfg(test)]
    pub async fn is_song_hidden(&self, path: &str) -> Result<bool, DatabaseError> {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM hidden_songs WHERE path = ?")
            .bind(path)
            .fetch_one(&self.pool)
            .await?;

        Ok(count > 0)
    }

    /// 获取所有隐藏的歌曲路径
    ///
    /// 用 EXISTS 过滤未入库路径，与计数口径一致
    /// （hidden_songs 对 songs 没有外键，历史数据可能含未入库路径，不过滤会出现
    /// 「计数/路径数量」与「列表长度」不一致）。
    pub async fn get_hidden_paths(&self) -> Result<Vec<String>, DatabaseError> {
        let paths = sqlx::query_scalar::<_, String>(
            "SELECT h.path FROM hidden_songs h \
             WHERE EXISTS (SELECT 1 FROM songs WHERE songs.path = h.path) \
             ORDER BY h.hidden_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(paths)
    }

    /// 解除历史上被自动隐藏、但当前可内置解密播放的 NCM 歌曲。
    ///
    /// 只处理已成功解析元数据（非「无法播放 / 不支持的格式」占位）的 `.ncm`，解析失败的
    /// 历史占位仍保留隐藏状态；不写入 `unhidden_overrides`，因为后续扫描已不再自动隐藏
    /// 可播放的 NCM。
    pub async fn unhide_auto_hidden_ncm_songs(&self) -> Result<u64, DatabaseError> {
        let result = sqlx::query(
            "DELETE FROM hidden_songs \
             WHERE path IN ( \
               SELECT path FROM songs \
               WHERE lower(path) LIKE '%.ncm' AND NOT (artist = ? AND album = ?) \
             )",
        )
        .bind(crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST)
        .bind(crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM)
        .execute(&self.pool)
        .await?;

        Ok(result.rows_affected())
    }

    /// 批量隐藏歌曲
    ///
    /// - `is_auto = true`：跳过 [`unhidden_overrides`] 中的路径，让用户手动取消隐藏的
    ///   意愿不会被下一次扫描静默撤销
    /// - `is_auto = false`：清除这些路径的「取消隐藏」标记（用户改主意了）
    pub async fn hide_songs_batch(
        &self,
        paths: Vec<String>,
        is_auto: bool,
    ) -> Result<usize, DatabaseError> {
        if paths.is_empty() {
            return Ok(0);
        }

        let mut tx = self.pool.begin().await?;

        let paths = if is_auto {
            let overridden: std::collections::HashSet<String> =
                sqlx::query_scalar("SELECT path FROM unhidden_overrides")
                    .fetch_all(&mut *tx)
                    .await?
                    .into_iter()
                    .collect();
            if overridden.is_empty() {
                paths
            } else {
                paths
                    .into_iter()
                    .filter(|p| !overridden.contains(p))
                    .collect()
            }
        } else {
            for chunk in paths.chunks(500) {
                let placeholders = vec!["?"; chunk.len()].join(",");
                let sql = format!(
                    "DELETE FROM unhidden_overrides WHERE path IN ({})",
                    placeholders
                );
                let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
                for path in chunk {
                    query = query.bind(path);
                }
                query.execute(&mut *tx).await?;
            }
            paths
        };

        let mut count = 0usize;

        // EXISTS 守卫：hidden_songs 对 songs 没有外键，直接写入未入库路径会让
        // get_hidden_count（COUNT(*)）与 get_hidden_songs（INNER JOIN）/
        // get_hidden_paths（EXISTS）口径不一致 —— 界面显示「隐藏 N 首」但列表只有 M 首，
        // 而且这些路径不在 songs 表里，扫描也永远清不到它们。
        let mut existing: Vec<String> = Vec::new();
        for chunk in paths.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let sql = format!("SELECT path FROM songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query_scalar::<_, String>(sqlx::AssertSqlSafe(sql));
            for path in chunk {
                query = query.bind(path);
            }
            existing.extend(query.fetch_all(&mut *tx).await?);
        }
        if existing.is_empty() {
            tx.commit().await?;
            return Ok(0);
        }
        let paths = existing;

        // 每条记录只绑定 path；400 条远低于 SQLite 单语句变量上限 999。
        // 使用 INSERT OR IGNORE：已存在的记录不会被覆盖，保留原有的 hidden_at。
        for chunk in paths.chunks(400) {
            let placeholders = (0..chunk.len())
                .map(|_| "(?)")
                .collect::<Vec<_>>()
                .join(",");
            let sql = format!(
                "INSERT OR IGNORE INTO hidden_songs (path) VALUES {}",
                placeholders
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            count += result.rows_affected() as usize;
        }

        tx.commit().await?;
        info!("Batch hidden {} songs", count);
        Ok(count)
    }

    /// 批量取消隐藏
    pub async fn unhide_songs_batch(&self, paths: Vec<String>) -> Result<usize, DatabaseError> {
        if paths.is_empty() {
            return Ok(0);
        }

        let mut tx = self.pool.begin().await?;
        let mut count = 0usize;

        for chunk in paths.chunks(400) {
            let placeholders = vec!["?"; chunk.len()].join(",");

            // 记录「用户取消过隐藏」，否则下次扫描的自动隐藏会把这次操作静默撤销。
            // 一条 SQL 处理整批：`SELECT ... WHERE path IN (...)` 从 songs 取交集，
            // 未入库路径天然被排除，从而满足外键约束（unhidden_overrides.path → songs.path）。
            // （逐个路径单独 INSERT 会产生 N 次数据库往返，没有必要。）
            let sql_override = format!(
                "INSERT OR IGNORE INTO unhidden_overrides (path) \
                 SELECT path FROM songs WHERE path IN ({})",
                placeholders
            );
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql_override));
            for path in chunk {
                query = query.bind(path);
            }
            query.execute(&mut *tx).await?;

            let sql = format!("DELETE FROM hidden_songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            count += result.rows_affected() as usize;
        }

        tx.commit().await?;
        info!("Batch unhidden {} songs", count);
        Ok(count)
    }

    /// 清空隐藏列表
    ///
    /// 同时清空「取消隐藏」标记：用户点的是「清空隐藏列表」，期望回到初始状态，
    /// 而不是让之前的取消隐藏意愿继续阻止后续扫描自动隐藏加密歌曲。
    pub async fn clear_hidden_songs(&self) -> Result<usize, DatabaseError> {
        let mut tx = self.pool.begin().await?;

        let result = sqlx::query("DELETE FROM hidden_songs")
            .execute(&mut *tx)
            .await?;

        sqlx::query("DELETE FROM unhidden_overrides")
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;

        let count = result.rows_affected() as usize;
        info!("Cleared {} hidden songs", count);
        Ok(count)
    }

    /// 获取隐藏歌曲数量
    /// 仅测试用（同 is_song_hidden）
    #[cfg(test)]
    pub async fn get_hidden_count(&self) -> Result<i64, DatabaseError> {
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM hidden_songs h \
             WHERE EXISTS (SELECT 1 FROM songs WHERE songs.path = h.path)",
        )
        .fetch_one(&self.pool)
        .await?;

        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use crate::database::test_support::{insert_song, setup_db};

    // ===== 隐藏歌曲：计数口径与「取消隐藏」记忆 =====

    #[tokio::test]
    async fn test_hidden_count_matches_list() {
        // 回归：hidden_songs 对 songs 没有外键，可能残留未入库路径的记录，
        // 而 get_hidden_count 原先直接 COUNT(*) → 界面显示的数量比列表多。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        db.hide_song("/music/a.mp3", false).await.unwrap();

        // 直接写入一条指向未入库路径的隐藏记录（模拟历史数据）
        sqlx::query("INSERT INTO hidden_songs (path) VALUES ('/music/ghost.mp3')")
            .execute(&db.pool)
            .await
            .unwrap();

        assert_eq!(
            db.get_hidden_count().await.unwrap(),
            1,
            "计数必须与列表口径一致（排除未入库路径）"
        );
        assert_eq!(
            db.get_hidden_paths().await.unwrap(),
            vec!["/music/a.mp3".to_string()],
            "路径列表同样要排除未入库路径"
        );
    }

    #[tokio::test]
    async fn test_auto_hide_skips_manually_unhidden() {
        // 回归：加密歌曲每次扫描都会被自动隐藏，而用户取消隐藏原先只是 DELETE，
        // 没有任何地方记住「用户取消过」→ 下次扫描又把同一首歌隐藏回来。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/enc.ncm", "Enc", "X", "Y").await;

        // 首次扫描：自动隐藏
        db.hide_songs_batch(vec!["/music/enc.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(db.is_song_hidden("/music/enc.ncm").await.unwrap());

        // 用户手动取消隐藏
        db.unhide_song("/music/enc.ncm").await.unwrap();
        assert!(!db.is_song_hidden("/music/enc.ncm").await.unwrap());

        // 再次扫描：自动隐藏必须跳过它
        db.hide_songs_batch(vec!["/music/enc.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(
            !db.is_song_hidden("/music/enc.ncm").await.unwrap(),
            "用户取消过隐藏的歌曲不应被再次自动隐藏"
        );

        // 用户又主动隐藏 → 表达最新意愿，取消隐藏标记应被清除
        db.hide_song("/music/enc.ncm", false).await.unwrap();
        assert!(db.is_song_hidden("/music/enc.ncm").await.unwrap());
        db.hide_songs_batch(vec!["/music/enc.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(
            db.is_song_hidden("/music/enc.ncm").await.unwrap(),
            "用户重新隐藏后应保持隐藏"
        );
    }

    #[tokio::test]
    async fn test_batch_unhide_remembers_override() {
        // 批量取消隐藏（前端多选）同样要写入取消隐藏标记
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.ncm", "A", "X", "Y").await;

        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();
        db.unhide_songs_batch(vec!["/music/a.ncm".to_string()])
            .await
            .unwrap();
        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();

        assert!(
            !db.is_song_hidden("/music/a.ncm").await.unwrap(),
            "批量取消隐藏同样应阻止后续自动隐藏"
        );
    }

    #[tokio::test]
    async fn test_unhide_unknown_song_does_not_error() {
        // unhidden_overrides 有外键指向 songs(path)，未入库路径必须被 EXISTS 守卫拦下
        let (db, _tmp) = setup_db().await;
        db.unhide_song("/music/not-scanned.mp3")
            .await
            .expect("未入库歌曲取消隐藏不应触发外键错误");
    }

    #[tokio::test]
    async fn test_hide_songs_batch_skips_unknown_paths() {
        // 回归 #14：hidden_songs 对 songs 没有外键，未入库路径不得写入 ——
        // 否则 get_hidden_count（COUNT(*)）与 get_hidden_songs（INNER JOIN）/
        // get_hidden_paths（EXISTS）口径不一致，界面「隐藏 N 首」但列表只有 M 首。
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/known.mp3", "Known", "X", "Y").await;

        let hidden = db
            .hide_songs_batch(
                vec![
                    "/music/known.mp3".to_string(),
                    "/music/never-scanned.mp3".to_string(),
                ],
                false,
            )
            .await
            .unwrap();

        assert_eq!(hidden, 1, "只有已入库路径应被隐藏");
        assert_eq!(db.get_hidden_count().await.unwrap(), 1);
        assert_eq!(
            db.get_hidden_paths().await.unwrap(),
            vec!["/music/known.mp3".to_string()]
        );
    }

    #[tokio::test]
    async fn test_unhide_auto_hidden_ncm_songs_restores_only_playable_records() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/good.ncm", "Good NCM", "Artist", "Album").await;
        insert_song(
            &db,
            "/music/GOOD-UPPER.NCM",
            "Good Upper",
            "Artist",
            "Album",
        )
        .await;
        let mut bad_ncm = crate::database::test_support::make_song("/music/bad.ncm", "Bad NCM");
        bad_ncm.artist = crate::constants::UNSUPPORTED_PLACEHOLDER_ARTIST.to_string();
        bad_ncm.album = crate::constants::UNSUPPORTED_PLACEHOLDER_ALBUM.to_string();
        bad_ncm.is_placeholder = true;
        db.upsert_songs(&[bad_ncm]).await.unwrap();
        insert_song(
            &db,
            "/music/encrypted.qmc0",
            "Encrypted",
            "无法播放",
            "不支持的格式",
        )
        .await;

        db.hide_songs_batch(
            vec![
                "/music/good.ncm".to_string(),
                "/music/GOOD-UPPER.NCM".to_string(),
                "/music/bad.ncm".to_string(),
                "/music/encrypted.qmc0".to_string(),
            ],
            true,
        )
        .await
        .unwrap();

        let restored = db.unhide_auto_hidden_ncm_songs().await.unwrap();
        assert_eq!(restored, 2, "只恢复已解析元数据的可播放 NCM");
        assert!(!db.is_song_hidden("/music/good.ncm").await.unwrap());
        assert!(!db.is_song_hidden("/music/GOOD-UPPER.NCM").await.unwrap());
        assert!(db.is_song_hidden("/music/bad.ncm").await.unwrap());
        assert!(db.is_song_hidden("/music/encrypted.qmc0").await.unwrap());
    }

    #[tokio::test]
    async fn test_clear_hidden_songs_clears_overrides() {
        // 「清空隐藏列表」应回到初始状态：连取消隐藏的标记一起清掉，
        // 否则后续扫描不会再自动隐藏加密歌曲
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.ncm", "A", "X", "Y").await;

        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();
        db.unhide_song("/music/a.ncm").await.unwrap();

        db.clear_hidden_songs().await.unwrap();

        db.hide_songs_batch(vec!["/music/a.ncm".to_string()], true)
            .await
            .unwrap();
        assert!(
            db.is_song_hidden("/music/a.ncm").await.unwrap(),
            "清空隐藏列表后应恢复自动隐藏行为"
        );
    }
}
