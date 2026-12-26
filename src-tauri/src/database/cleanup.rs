use super::*;
use rayon::prelude::*;
use std::collections::HashSet;

/// 沿祖先链向上找到第一个**真实存在**的目录。
fn nearest_existing_ancestor(path: &std::path::Path) -> Option<std::path::PathBuf> {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if dir.exists() {
            return Some(dir.to_path_buf());
        }
        cur = dir.parent();
    }
    None
}

/// 祖先链上是否存在**悬空符号链接**（`lstat` 是链接、但跟随目标后不可达）。
///
/// 二级文件夹以符号链接的形式挂在曲库根下；外接盘未挂载时，该链接本身仍在，
/// 但 `exists()`（跟随目标）返回 `false`。这类「不存在」是**环境暂时不可达**，
/// 而不是用户删除了文件/目录，必须与真实删除区分开。
///
/// 判定方式：沿祖先链向上，遇到真实存在的目录即可停止（其上方的祖先必然可达）；
/// 只要途中发现某个目录不存在但 `lstat` 报告它是符号链接，就说明链断在这里。
fn has_dangling_symlink_ancestor(path: &std::path::Path) -> bool {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if dir.exists() {
            return false;
        }
        if std::fs::symlink_metadata(dir)
            .map(|meta| meta.file_type().is_symlink())
            .unwrap_or(false)
        {
            return true;
        }
        cur = dir.parent();
    }
    false
}

/// 判断一个「文件不存在」的路径是否可以**确定**为已被删除，从而安全地清理其 DB 记录。
///
/// 判定成立条件（任一）：
///
/// 1. **父目录仍然存在** —— 文件确实从存在的目录里消失了。
/// 2. 父目录也不存在，但**最近存在的祖先仍在曲库根 `music_root` 内** —— 典型场景是
///    用户删掉了整个专辑目录（`Music/Album1/`）：路径的父目录与自身都不存在，
///    而最近存在的祖先就是 `Music`（曲库根本身）或其下的其他子目录。此时曲库区域
///    可达、文件确实没了，可以清理。
///
/// 若都不成立则一律跳过：外接盘/网络盘未挂载、或二级文件夹的符号链接目标临时
/// 不可达时，该区域下**所有**歌曲的 `Path::exists()` 都会返回 `false`。若据此清理，
/// 会把整盘歌曲连同 `liked_songs` / `play_counts` / `play_history`
/// （经 FK ON DELETE CASCADE）一并永久删除，而源文件其实并未删除——属于不可恢复
/// 的数据丢失。
///
/// ⚠️ 二级文件夹的符号链接目标不可达时，最近存在的祖先**仍会落在曲库根内**
/// （链接就挂在根下），单靠条件 2 会误判为「已删除」。因此条件 2 之前必须先排除
/// 悬空符号链接祖孙链（见 [`has_dangling_symlink_ancestor`]）。
///
/// 缺少条件 2 时，整目录被删的歌曲记录将**永不清理**（列表可见、播放/收藏/删除
/// 却全被路径校验拒绝），见 #3。
fn is_path_confirmably_deleted(path: &str, music_root: Option<&std::path::Path>) -> bool {
    let file_path = std::path::Path::new(path);

    // 父目录存在 → 该文件确实从存在的目录中消失了，可安全清理
    if let Some(parent) = file_path.parent() {
        if parent.exists() {
            return true;
        }
    }

    // 祖先链断在悬空符号链接上（外接盘未挂载的二级文件夹）→ 环境不可达，不是删除
    if has_dangling_symlink_ancestor(file_path) {
        return false;
    }

    // 父目录也不存在：只有当最近存在的祖先仍在曲库根内，才说明「曲库区域可达、
    // 只是这个目录被删了」，而不是整片区域（外接盘/链接目标）不可达。
    let (Some(root), Some(ancestor)) = (music_root, nearest_existing_ancestor(file_path)) else {
        return false;
    };
    ancestor.starts_with(root)
}

/// 判断 `path` 是否位于任一 `bases` 等价形式之下（组件级比较）。
///
/// 先比原始形式（零 IO）；都不匹配时再 canonicalize（解析符号链接、`.`/`..`）
/// 比一次。文件可能已不存在（换目录前被删、或旧盘不可达），此时退一步只解析
/// 父目录再拼回文件名 —— 否则「等价路径」保护会在文件缺失时失效。
fn is_path_under_any(path: &std::path::Path, bases: &[std::path::PathBuf]) -> bool {
    if bases.iter().any(|base| path.starts_with(base)) {
        return true;
    }

    if let Ok(canon) = path.canonicalize() {
        return bases.iter().any(|base| canon.starts_with(base));
    }

    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return false;
    };
    let Ok(parent_canon) = parent.canonicalize() else {
        return false;
    };
    let joined = parent_canon.join(name);
    bases.iter().any(|base| joined.starts_with(base))
}

/// 在 blocking 线程池中筛出「文件缺失且可确认已删除」的路径。
///
/// 存在性检查是同步 IO，放在 rayon 并行池里执行，避免阻塞 tokio 执行器；
/// 判定规则见 `is_path_confirmably_deleted`。
async fn filter_confirmably_deleted(
    paths: Vec<String>,
    music_root: Option<std::path::PathBuf>,
) -> Result<Vec<String>, DatabaseError> {
    tokio::task::spawn_blocking(move || {
        paths
            .into_par_iter()
            .filter(|path| !std::path::Path::new(path).exists())
            .filter(|path| is_path_confirmably_deleted(path, music_root.as_deref()))
            .collect()
    })
    .await
    .map_err(|e| DatabaseError::Io(std::io::Error::other(e.to_string())))
}

/// 按 SQLite `LIKE ... ESCAPE '\'` 规则转义字面量中的 `\`、`%`、`_`。
fn escape_like_literal(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

/// 构造 `cleanup_nonexistent_songs_in_folder` 的范围前缀模式。
///
/// 旧实现固定拼 `{normalized}/%`，在 Windows DB 存原生 `C:\Music\...` 路径时
/// 除以 `/` 之外的分隔符不匹配，导致 `CleanupScope::Folder` 清理永远查不到记录。
/// 这里按调用方平台分隔符构造：
/// - 目录本身与分隔符分别做 LIKE 转义（Windows 字面 `\` 在 ESCAPE `\` 下写成 `\\`）；
/// - trim 尾部 `/` 与 `\`，避免尾部分隔符拼出双分隔符；
/// - 末尾保留未转义的 `%`，匹配该目录下任意深度子路径。
fn build_folder_like_pattern(folder_path: &str, separator: char) -> String {
    let normalized = folder_path.trim_end_matches(['/', '\\']);
    let mut pattern = escape_like_literal(normalized);
    pattern.push_str(&escape_like_literal(&separator.to_string()));
    pattern.push('%');
    pattern
}

impl Database {
    /// 清理不存在的歌曲 - 分批处理，只查path避免全量加载
    /// 利用 FK ON DELETE CASCADE：删除 songs 时自动清理 play_counts/play_history/liked_songs；
    /// hidden_songs 无 FK 级联，需显式批量删除。
    ///
    /// ⚠️ 数据安全护栏：仅删除「父目录仍存在」的缺失文件。
    /// 若某缺失路径的父目录也不存在（如外接盘未挂载、二级文件夹符号链接目标
    /// 临时不可达），说明整片区域处于临时不可判定状态，此时 `!exists()` 是因为
    /// 挂载点消失而非文件真正被删除。直接删除会级联清掉整盘歌曲的喜欢/播放历史/
    /// 播放次数，且文件既未真正删、记录不可恢复。故一律跳过，待下次可达时再判定。
    /// 清理磁盘上已不存在的歌曲记录。
    ///
    /// 跳过本次扫描遍历已确认仍在磁盘上的路径（`known_present`），避免对全库每首歌
    /// 再做一遍 `exists()`。只有「DB 有、本次遍历没见到」的候选路径才进入存在性/
    /// 数据安全护栏判定；大幅降低大曲库刷新时的重复 stat（#250）。安全性不降低：
    /// 未在本次遍历出现的路径仍逐个走 [`is_path_confirmably_deleted`] 的父目录/
    /// 悬空链接护栏。无扫描结果时传空集合即可退回全量校验。
    pub async fn cleanup_nonexistent_songs(
        &self,
        known_present: &HashSet<String>,
    ) -> Result<usize, DatabaseError> {
        let paths: Vec<String> = sqlx::query_scalar("SELECT path FROM songs")
            .fetch_all(&self.pool)
            .await?;

        let candidates: Vec<String> = paths
            .into_iter()
            .filter(|path| !known_present.contains(path))
            .collect();
        if candidates.is_empty() {
            return Ok(0);
        }

        // 曲库根：用于判定「整个专辑目录被删」这类父目录也不存在的场景
        // （见 is_path_confirmably_deleted）。读不到设置时退回最保守的判定。
        let music_root = match self.get_setting("music_folder").await {
            Ok(Some(folder)) if !folder.trim().is_empty() => Some(std::path::PathBuf::from(folder)),
            _ => None,
        };

        let non_existent = filter_confirmably_deleted(candidates, music_root).await?;

        let removed_count = self.delete_songs_by_paths(&non_existent).await?;

        info!(
            "Cleanup complete: removed {} non-existent songs",
            removed_count
        );
        Ok(removed_count)
    }

    /// 清理指定文件夹下不存在的歌曲（限定范围，避免扫描子文件夹时误删其他文件夹的歌曲）
    /// 限定文件夹范围的 [`Self::cleanup_nonexistent_songs`] 版本：
    /// 只清理 `folder_path` 下未出现在 `known_present` 的缺失歌曲。
    pub async fn cleanup_nonexistent_songs_in_folder(
        &self,
        folder_path: &str,
        known_present: &HashSet<String>,
    ) -> Result<usize, DatabaseError> {
        // 空文件夹路径防御：避免 pattern="%" 匹配全表
        if folder_path.trim().is_empty() {
            return Ok(0);
        }

        // 只查询该文件夹下的歌曲路径。模式按平台分隔符构造并转义字面量，避免 Windows
        // DB 路径 `C:\Music\...` 与固定 `/` 前缀不匹配；同时 trim 尾部 `/`/`\`，
        // 避免 `/music/foo/%` 或 `C:\Music\\%` 拼出双分隔符。
        let pattern = build_folder_like_pattern(folder_path, std::path::MAIN_SEPARATOR);
        let paths: Vec<String> =
            sqlx::query_scalar("SELECT path FROM songs WHERE path LIKE ?1 ESCAPE '\\'")
                .bind(&pattern)
                .fetch_all(&self.pool)
                .await?;
        let paths: Vec<String> = paths
            .into_iter()
            .filter(|path| !known_present.contains(path))
            .collect();

        if paths.is_empty() {
            return Ok(0);
        }

        // 扫描根即本次清理的判定基准：根下的子目录被整体删除时，
        // 最近存在的祖先就是这个根，可确认为真实删除（见 is_path_confirmably_deleted）。
        // 用原始 folder_path 保留根盘符/根目录语义（不能把 `C:\` trim 成 `C:`）。
        let non_existent =
            filter_confirmably_deleted(paths, Some(std::path::PathBuf::from(folder_path))).await?;

        let removed_count = self.delete_songs_by_paths(&non_existent).await?;

        info!(
            "Cleanup in folder complete: removed {} non-existent songs",
            removed_count
        );
        Ok(removed_count)
    }

    /// 删除不在 `folder` 下的歌曲记录，返回删除数。
    ///
    /// # 用途：用户更换音乐文件夹
    ///
    /// 换目录后，旧目录的歌曲记录仍在库里，但路径校验
    /// （[`crate::path_validator::is_path_in_music_folder`]）会因路径不在新目录内
    /// 而全部拒绝 —— 它们在列表里可见，播放 / 收藏 / 取歌词 / 删除却都返回
    /// "Access denied"，且没有自愈路径。这里把它们的记录清掉。
    ///
    /// 与 [`Self::cleanup_nonexistent_songs`] 的区别：那个按「文件是否还在磁盘上」
    /// 判定，这个按「是否还在当前曲库根下」判定 —— 换曲库时旧文件通常**仍在**磁盘上，
    /// 所以前者不会清理它们。
    ///
    /// ⚠️ 会经 FK ON DELETE CASCADE 一并删除这些歌曲的喜欢/播放历史/播放次数，
    /// 因此调用方必须确保这是用户的明确意图（更换音乐文件夹），而非被动状态变化。
    pub async fn cleanup_songs_outside_folder(&self, folder: &str) -> Result<usize, DatabaseError> {
        if folder.trim().is_empty() {
            return Ok(0);
        }

        let paths: Vec<String> = sqlx::query_scalar("SELECT path FROM songs")
            .fetch_all(&self.pool)
            .await?;

        // 用 Path::starts_with 做**组件级**比较，而不是字符串前缀：
        // 后者会把 /Music2/a.mp3 误判为 /Music 的子路径。
        // 二级文件夹的歌曲在 DB 里存的是链接路径（`{music_folder}/link/x.mp3`），
        // 因此仍能通过组件级前缀检查，不会被误删。
        //
        // 同时兼顾「等价路径」：用户可能选中与当前曲库**指向同一目录**的另一种写法
        // （符号链接 / `.` `..` / 尾部斜杠）。若只按原始字符串判定，整库都会被判成
        // 范围外 → 级联删除喜欢/播放历史且不可恢复。这里把原始形式与 canonicalize
        // 形式都当作基准：只有两种形式**都**判定为「在外」才真正清理。
        let base = std::path::Path::new(folder);
        let base_aliases = crate::paths::folder_aliases(folder);

        // canonicalize 是同步 IO：原始形式不匹配的路径才走慢路径，且整体放到
        // blocking 池，避免阻塞 tokio 执行器。
        let outside: Vec<String> = tokio::task::spawn_blocking(move || {
            paths
                .into_par_iter()
                .filter(|p| !is_path_under_any(std::path::Path::new(p), &base_aliases))
                .collect()
        })
        .await
        .map_err(|e| DatabaseError::Io(std::io::Error::other(e.to_string())))?;

        if outside.is_empty() {
            return Ok(0);
        }

        // ⚠️ 护栏：新目录必须「看起来像个音乐库」（至少含一个可播放音频文件）才删除。
        //
        // 系统选择器选中的目录必然是目录，所以仅判断「是目录」对最常见的误操作
        // （选错一个空目录）完全无效：所有歌曲都判为范围外 → 整库记录连同喜欢/
        // 播放历史被级联删除且不可恢复。失败方向必须安全：判不过就跳过清理，
        // 后果只是旧记录暂时留着（下次目录有内容后自动清掉），而不是删光。
        //
        // 放在这个唯一删除入口，设置页与启动扫描两个调用点自动都被覆盖 ——
        // 只修调用方的话，被跳过的清理会在下次启动扫描时补删。
        if !crate::paths::folder_contains_audio(base) {
            warn!(
                "Skipped cleanup of {} song(s): '{}' does not look like a music folder \
                 (no playable audio file found). Wrong directory selected?",
                outside.len(),
                folder
            );
            return Ok(0);
        }

        info!(
            "Removing {} song(s) outside the current music folder ({})",
            outside.len(),
            folder
        );
        self.delete_songs_by_paths(&outside).await
    }

    /// 按路径批量删除歌曲记录，返回实际删除的 songs 行数。
    ///
    /// 每批 50 条：既避开 SQLite 的变量数上限，也让长事务尽早释放写锁。
    /// 删除 songs 时 FK ON DELETE CASCADE 会自动清理 play_counts /
    /// play_history / liked_songs；hidden_songs 没有外键，需显式删除。
    async fn delete_songs_by_paths(&self, paths: &[String]) -> Result<usize, DatabaseError> {
        let mut removed_count = 0usize;

        for chunk in paths.chunks(50) {
            let placeholders = vec!["?"; chunk.len()].join(",");
            let mut tx = self.pool.begin().await?;

            let sql_hidden = format!("DELETE FROM hidden_songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql_hidden));
            for path in chunk {
                query = query.bind(path);
            }
            query.execute(&mut *tx).await?;

            let sql_songs = format!("DELETE FROM songs WHERE path IN ({})", placeholders);
            let mut query = sqlx::query(sqlx::AssertSqlSafe(sql_songs));
            for path in chunk {
                query = query.bind(path);
            }
            let result = query.execute(&mut *tx).await?;
            removed_count += result.rows_affected() as usize;

            tx.commit().await?;
        }

        Ok(removed_count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::test_support::{insert_song, make_song, setup_db};
    use tempfile::TempDir;

    // ===== cleanup_nonexistent_songs 数据安全护栏 =====

    #[tokio::test]
    async fn test_cleanup_removes_song_whose_parent_dir_still_exists() {
        // 父目录仍在、文件被删 → 属于真实删除，应清理
        let (db, tmp) = setup_db().await;
        let album = tmp.path().join("album");
        std::fs::create_dir_all(&album).unwrap();
        let song_path = album.join("gone.mp3");
        std::fs::write(&song_path, b"fake").unwrap();

        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "Gone")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();

        // 删除文件，保留父目录
        std::fs::remove_file(&song_path).unwrap();

        let removed = db.cleanup_nonexistent_songs(&HashSet::new()).await.unwrap();
        assert_eq!(removed, 1, "父目录存在时缺失文件应被清理");
        assert!(db.get_songs().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn test_cleanup_keeps_songs_when_whole_tree_unreachable() {
        // 父目录也不存在（外接盘未挂载 / 二级文件夹符号链接目标消失）→ 不可判定，
        // 必须保留记录，否则会级联删掉 liked_songs 等用户数据且不可恢复
        let (db, tmp) = setup_db().await;
        let unmounted = tmp.path().join("not-mounted-drive").join("album");
        let song_path = unmounted.join("song.mp3");

        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "OnUnmountedDrive")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();
        db.increment_play_count(&song_path.to_string_lossy())
            .await
            .unwrap();

        // 整个挂载点都不存在
        let removed = db.cleanup_nonexistent_songs(&HashSet::new()).await.unwrap();

        assert_eq!(removed, 0, "整片区域不可达时不得清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 1, "歌曲记录应保留");
        assert!(
            !db.get_liked_songs().await.unwrap().is_empty(),
            "喜欢记录不得被级联删除"
        );
        assert!(
            !db.get_play_counts().await.unwrap().is_empty(),
            "播放次数不得被级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_removes_songs_when_whole_album_dir_deleted() {
        // 回归 #3：用户删掉整个专辑目录（父目录也不存在）后，记录此前永不清理 ——
        // 列表里一直可见，而播放/收藏/删除全被路径校验拒绝，且无自愈路径。
        // 曲库根本身仍可达时，应判定为「文件确实已被删除」并清理。
        let (db, tmp) = setup_db().await;
        let music = tmp.path().join("Music");
        let album = music.join("Album1");
        std::fs::create_dir_all(&album).unwrap();
        let song_path = album.join("song.mp3");
        std::fs::write(&song_path, b"fake").unwrap();

        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();
        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "Gone")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();

        // 删除整个专辑目录（连同文件），曲库根仍在
        std::fs::remove_dir_all(&album).unwrap();

        let removed = db.cleanup_nonexistent_songs(&HashSet::new()).await.unwrap();

        assert_eq!(removed, 1, "曲库根可达时，整目录被删的歌曲应被清理");
        assert!(db.get_songs().await.unwrap().is_empty(), "记录应被清理");
        assert!(
            db.get_liked_paths().await.unwrap().is_empty(),
            "喜欢记录应随歌曲级联删除"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn test_cleanup_keeps_songs_under_dangling_symlink() {
        // 回归（严重）：二级文件夹是符号链接、其目标所在的外接盘未挂载时，
        // 链接本身仍在但 exists() 为 false。若只用「最近存在的祖先仍在曲库根内」
        // 判定，会把它当成「整目录被删」——最近存在的祖先正是曲库根本身 ——
        // 从而误删整盘歌曲连同喜欢/播放历史（不可恢复）。
        let (db, tmp) = setup_db().await;
        let music = tmp.path().join("Music");
        std::fs::create_dir_all(&music).unwrap();
        db.set_setting("music_folder", music.to_str().unwrap())
            .await
            .unwrap();

        // 指向一个不存在的位置，模拟未挂载的外接盘
        let dangling_target = tmp.path().join("not-mounted").join("album");
        let link = music.join("ext");
        std::os::unix::fs::symlink(&dangling_target, &link).unwrap();

        let song_path = link.join("song.mp3");
        db.upsert_songs(&[make_song(&song_path.to_string_lossy(), "OnUnmountedDrive")])
            .await
            .unwrap();
        db.toggle_like(&song_path.to_string_lossy(), true)
            .await
            .unwrap();

        let removed = db.cleanup_nonexistent_songs(&HashSet::new()).await.unwrap();

        assert_eq!(removed, 0, "悬空符号链接下的歌曲不得被清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 1, "记录应保留");
        assert!(
            !db.get_liked_paths().await.unwrap().is_empty(),
            "喜欢记录不得被级联删除"
        );
    }

    #[cfg(unix)]
    #[test]
    fn test_has_dangling_symlink_ancestor() {
        let tmp = TempDir::new().unwrap();
        let real = tmp.path().join("real");
        std::fs::create_dir_all(&real).unwrap();
        let dangling = tmp.path().join("dangling");
        std::os::unix::fs::symlink(tmp.path().join("nowhere"), &dangling).unwrap();

        assert!(
            has_dangling_symlink_ancestor(&dangling.join("a.mp3")),
            "悬空符号链接下的路径应被识别"
        );
        assert!(
            !has_dangling_symlink_ancestor(&real.join("a.mp3")),
            "真实目录下的路径不应被识别"
        );
        assert!(
            !has_dangling_symlink_ancestor(&real.join("gone").join("a.mp3")),
            "普通缺失目录（非链接）不应被识别"
        );
    }

    #[test]
    fn test_is_path_confirmably_deleted() {
        let tmp = TempDir::new().unwrap();
        let dir = tmp.path().join("exists");
        std::fs::create_dir_all(&dir).unwrap();

        // 父目录存在 + 文件不存在 → 可判定为已删除
        assert!(is_path_confirmably_deleted(
            &dir.join("missing.mp3").to_string_lossy(),
            None
        ));
        // 父目录也不存在、且没有曲库根可参照 → 不可判定
        assert!(!is_path_confirmably_deleted(
            &tmp.path()
                .join("no-such-dir")
                .join("a.mp3")
                .to_string_lossy(),
            None
        ));

        // 整个专辑目录被删，但曲库根本身仍在 → 曲库区域可达，可判定为已删除
        let music = tmp.path().join("Music");
        std::fs::create_dir_all(&music).unwrap();
        assert!(is_path_confirmably_deleted(
            &music.join("Album1").join("a.mp3").to_string_lossy(),
            Some(&music)
        ));
        // 曲库根之外（如外接盘未挂载，最近存在的祖先是 /Volumes 或 tmp）→ 不可判定
        let unmounted = tmp.path().join("not-mounted").join("Music");
        assert!(!is_path_confirmably_deleted(
            &unmounted.join("a.mp3").to_string_lossy(),
            Some(&unmounted)
        ));
    }

    // ===== 更换音乐文件夹：清理不在新目录下的记录 =====

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder() {
        // 回归：换音乐文件夹后，旧目录的记录仍在库里但路径校验全部失败
        // （列表可见、操作全被拒），且旧文件还在磁盘上，cleanup_nonexistent_songs 不会清。
        // 目录用真实临时目录（护栏要求「新目录含音频」），DB 里混放新旧目录的记录。
        let (db, _tmp) = setup_db().await;
        let new_dir = TempDir::new().unwrap();
        std::fs::write(new_dir.path().join("song.flac"), b"x").unwrap();
        let new_str = new_dir.path().to_str().unwrap();

        let keep_path = format!("{}/c.mp3", new_str); // 在新目录下 → 保留
        insert_song(&db, "/old/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/old/sub/b.mp3", "B", "X", "Y").await;
        insert_song(&db, &keep_path, "C", "X", "Y").await;
        db.toggle_like("/old/a.mp3", true).await.unwrap();

        let removed = db.cleanup_songs_outside_folder(new_str).await.unwrap();

        assert_eq!(removed, 2, "只应删除不在新目录下的记录");
        let songs = db.get_songs().await.unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].path, keep_path);
        assert!(
            db.get_liked_paths().await.unwrap().is_empty(),
            "被清理歌曲的喜欢记录应随之级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_skipped_when_new_folder_has_no_audio() {
        // 🔴 核心护栏回归：用户用系统选择器选错了一个**空目录**（存在、是目录，
        // 但没有任何音频文件）→ 所有歌曲都被判为「范围外」→ 若不拦截，整库记录
        // 连同喜欢/播放历史被级联删除且不可恢复。
        let (db, _tmp) = setup_db().await;
        let empty_dir = TempDir::new().unwrap(); // 存在且是目录，但没有音频
        let empty_str = empty_dir.path().to_str().unwrap();

        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;
        insert_song(&db, "/music/b.mp3", "B", "X", "Y").await;
        db.toggle_like("/music/a.mp3", true).await.unwrap();

        let removed = db.cleanup_songs_outside_folder(empty_str).await.unwrap();

        assert_eq!(removed, 0, "新目录无音频 → 必须跳过清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 2, "记录不得被删");
        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec!["/music/a.mp3".to_string()],
            "喜欢记录不得被级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_skipped_when_new_folder_missing() {
        // 新目录不存在（外接盘未挂载 / 拼写错误）时，路径 is_dir() 已为 false
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/music/a.mp3", "A", "X", "Y").await;

        let removed = db
            .cleanup_songs_outside_folder("/definitely-not-a-real-folder-xyz")
            .await
            .unwrap();

        assert_eq!(removed, 0);
        assert_eq!(db.get_songs().await.unwrap().len(), 1, "记录不得被删");
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_sibling_prefix() {
        // 组件级 vs 字符串前缀：/Music2/b.mp3 的字符串前缀形如 /Music...，
        // 若用字符串 starts_with 会被误判为曲库内而漏删。
        let (db, _tmp) = setup_db().await;
        let base = TempDir::new().unwrap();
        std::fs::write(base.path().join("a.flac"), b"x").unwrap();
        let base_str = base.path().to_str().unwrap();

        // 在新曲库根下（按真实路径前缀），应保留
        let keep_path = format!("{}/a.mp3", base_str);
        insert_song(&db, &keep_path, "A", "X", "Y").await;
        // 伪造一个「字符串前缀像但组件级不是」的兄弟目录路径，应被清理
        insert_song(&db, &format!("{}2/b.mp3", base_str), "B", "X", "Y").await;

        let removed = db.cleanup_songs_outside_folder(base_str).await.unwrap();

        assert_eq!(removed, 1, "{base_str}2/b.mp3 不是组件级子路径，应被清理");
        let paths: Vec<String> = db
            .get_songs()
            .await
            .unwrap()
            .into_iter()
            .map(|s| s.path)
            .collect();
        assert_eq!(paths, vec![keep_path]);
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_equivalent_dotdot_path() {
        // 回归 #2：用户把曲库重新设成「指向同一目录的另一种写法」（此处为含 `..` 的
        // 等价路径）时，纯字符串前缀比较会把整库判成范围外 → 级联删除喜欢/播放历史
        // 且不可恢复。等价路径必须视为「仍在曲库内」。
        let (db, _tmp) = setup_db().await;
        let music = TempDir::new().unwrap();
        std::fs::write(music.path().join("a.flac"), b"x").unwrap();
        let music_str = music.path().to_str().unwrap();

        let song_path = format!("{}/a.mp3", music_str);
        insert_song(&db, &song_path, "A", "X", "Y").await;
        db.toggle_like(&song_path, true).await.unwrap();

        // 等价写法：Music/../Music（字符串不同，canonicalize 后相同）
        let equivalent = music.path().join("..").join(
            music
                .path()
                .file_name()
                .expect("temp dir should have a name"),
        );
        let removed = db
            .cleanup_songs_outside_folder(equivalent.to_str().unwrap())
            .await
            .unwrap();

        assert_eq!(removed, 0, "等价路径不得触发清理");
        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec![song_path],
            "喜欢记录不得被级联删除"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_equivalent_symlink_path() {
        // 回归 #2 的符号链接形态：旧曲库是符号链接路径，新设置选了它的真实目录。
        // DB 里存的是链接路径，canonicalize 后才与真实目录对齐，只有做等价比较
        // 才能避免把整库判成范围外。
        let (db, _tmp) = setup_db().await;
        let real = TempDir::new().unwrap();
        let real_str = real.path().to_str().unwrap();
        let song_real = real.path().join("a.mp3");
        std::fs::write(&song_real, b"fake").unwrap();

        let link_parent = TempDir::new().unwrap();
        let link = link_parent.path().join("MusicLink");
        std::os::unix::fs::symlink(real.path(), &link).unwrap();
        let song_via_link = link.join("a.mp3").to_string_lossy().to_string();

        insert_song(&db, &song_via_link, "A", "X", "Y").await;
        db.toggle_like(&song_via_link, true).await.unwrap();

        // 新曲库根是真实目录，与 DB 里的链接路径指向同一目录
        let removed = db.cleanup_songs_outside_folder(real_str).await.unwrap();

        assert_eq!(removed, 0, "符号链接等价路径不得触发清理");
        assert_eq!(
            db.get_liked_paths().await.unwrap(),
            vec![song_via_link],
            "喜欢记录不得被级联删除"
        );
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_keeps_secondary_link_songs() {
        // 二级文件夹的歌曲在 DB 里存的是**链接路径**（{music_folder}/link/x.mp3），
        // 因此换/保持目录时不应被误删
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/Music/link/x.mp3", "X", "X", "Y").await;
        insert_song(&db, "/Music/y.mp3", "Y", "X", "Y").await;

        let removed = db.cleanup_songs_outside_folder("/Music").await.unwrap();

        assert_eq!(removed, 0, "链接路径仍在曲库根下，不应被清理");
        assert_eq!(db.get_songs().await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn test_cleanup_songs_outside_folder_empty_folder_is_noop() {
        // 空目录路径防御：不能因为 path 为空就把整个曲库删掉
        let (db, _tmp) = setup_db().await;
        insert_song(&db, "/Music/a.mp3", "A", "X", "Y").await;

        assert_eq!(db.cleanup_songs_outside_folder("").await.unwrap(), 0);
        assert_eq!(db.cleanup_songs_outside_folder("   ").await.unwrap(), 0);
        assert_eq!(db.get_songs().await.unwrap().len(), 1);
    }
    #[tokio::test]
    async fn test_cleanup_excluding_known_present_skips_restat_and_keeps_record() {
        let (db, tmp) = setup_db().await;
        let album = tmp.path().join("album");
        std::fs::create_dir_all(&album).unwrap();
        let song_path = album.join("seen.mp3");
        std::fs::write(&song_path, b"fake").unwrap();
        let path_str = song_path.to_string_lossy().to_string();
        db.upsert_songs(&[make_song(&path_str, "Seen")])
            .await
            .unwrap();

        // 文件实际已被删除，但本次扫描声称见过它（模拟 WalkDir 已 stat 过）：
        // cleanup 不应再做存在性判断/误删。
        std::fs::remove_file(&song_path).unwrap();
        let mut seen = HashSet::new();
        seen.insert(path_str.clone());
        let removed = db.cleanup_nonexistent_songs(&seen).await.unwrap();
        assert_eq!(removed, 0);
        assert_eq!(db.get_songs().await.unwrap().len(), 1);

        // 不传 seen 时仍按原护栏清理，证明不是护栏失效
        let removed = db.cleanup_nonexistent_songs(&HashSet::new()).await.unwrap();
        assert_eq!(removed, 1);
        assert!(db.get_songs().await.unwrap().is_empty());
    }

    // ===== folder 范围清理 LIKE 前缀（S7-14）=====

    #[test]
    fn test_build_folder_like_pattern_unix_and_windows() {
        assert_eq!(build_folder_like_pattern("/Music", '/'), "/Music/%");
        assert_eq!(build_folder_like_pattern("/Music/", '/'), "/Music/%");
        assert_eq!(
            build_folder_like_pattern("/Mu%sic_x", '/'),
            r"/Mu\%sic\_x/%"
        );

        // Windows 下 `\` 既是路径分隔符又是 LIKE ESCAPE 字符，必须以 `\\` 出现。
        assert_eq!(
            build_folder_like_pattern(r"C:\Music", '\\'),
            r"C:\\Music\\%"
        );
        assert_eq!(
            build_folder_like_pattern("C:\\Music\\", '\\'),
            r"C:\\Music\\%"
        );
        assert_eq!(
            build_folder_like_pattern(r"C:\Mu%sic_x", '\\'),
            r"C:\\Mu\%sic\_x\\%"
        );
    }

    #[tokio::test]
    async fn test_windows_folder_like_pattern_matches_only_folder_scope() {
        let (db, _tmp) = setup_db().await;
        insert_song(&db, r"C:\Music\a.mp3", "A", "X", "Y").await;
        insert_song(&db, r"C:\Music\sub\b.mp3", "B", "X", "Y").await;
        insert_song(&db, r"C:\Music2\c.mp3", "C", "X", "Y").await;
        insert_song(&db, r"C:\Music%_x\d.mp3", "D", "X", "Y").await;

        let pattern = build_folder_like_pattern(r"C:\Music", '\\');
        let mut paths: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM songs WHERE path LIKE ?1 ESCAPE '\\' ORDER BY path",
        )
        .bind(&pattern)
        .fetch_all(&db.pool)
        .await
        .unwrap();
        paths.sort();
        assert_eq!(
            paths,
            vec![
                r"C:\Music\a.mp3".to_string(),
                r"C:\Music\sub\b.mp3".to_string()
            ],
            "Windows 前缀应匹配目标目录及子目录，不匹配 C:\\Music2 兄弟目录"
        );

        let special_pattern = build_folder_like_pattern(r"C:\Music%_x", '\\');
        let paths: Vec<String> = sqlx::query_scalar(
            "SELECT path FROM songs WHERE path LIKE ?1 ESCAPE '\\' ORDER BY path",
        )
        .bind(&special_pattern)
        .fetch_all(&db.pool)
        .await
        .unwrap();
        assert_eq!(
            paths,
            vec![r"C:\Music%_x\d.mp3".to_string()],
            "目录名中的 % 与 _ 必须按字面匹配，不能当通配符"
        );
    }

    #[tokio::test]
    async fn test_cleanup_nonexistent_songs_in_folder_only_removes_missing_in_scope() {
        let (db, tmp) = setup_db().await;
        let music = tmp.path().join("Music");
        let album = music.join("Album");
        let sibling = tmp.path().join("Music2");
        std::fs::create_dir_all(&album).unwrap();
        std::fs::create_dir_all(&sibling).unwrap();

        let missing_in_scope = album.join("gone.mp3");
        let existing_in_scope = music.join("keep.mp3");
        let missing_sibling = sibling.join("gone2.mp3");
        for path in [&missing_in_scope, &existing_in_scope, &missing_sibling] {
            std::fs::write(path, b"fake").unwrap();
        }
        let missing_in_scope_str = missing_in_scope.to_string_lossy().to_string();
        let existing_in_scope_str = existing_in_scope.to_string_lossy().to_string();
        let missing_sibling_str = missing_sibling.to_string_lossy().to_string();
        insert_song(&db, &missing_in_scope_str, "Gone", "X", "Y").await;
        insert_song(&db, &existing_in_scope_str, "Keep", "X", "Y").await;
        insert_song(&db, &missing_sibling_str, "Sibling", "X", "Y").await;

        // 删除目标目录内文件与兄弟目录文件；目标目录保留一个存在文件。
        std::fs::remove_file(&missing_in_scope).unwrap();
        std::fs::remove_file(&missing_sibling).unwrap();

        // 带尾部分隔符传入，验证 pattern trim 与根判定均正确。
        let folder_arg = format!("{}/", music.to_string_lossy());
        let removed = db
            .cleanup_nonexistent_songs_in_folder(&folder_arg, &HashSet::new())
            .await
            .unwrap();

        assert_eq!(removed, 1, "只应清理目标目录内已删除文件的记录");
        let mut paths: Vec<String> = db
            .get_songs()
            .await
            .unwrap()
            .into_iter()
            .map(|song| song.path)
            .collect();
        paths.sort();
        let mut expected = vec![existing_in_scope_str, missing_sibling_str];
        expected.sort();
        assert_eq!(paths, expected, "兄弟目录 Music2 的记录不得被误清理");
    }
}
