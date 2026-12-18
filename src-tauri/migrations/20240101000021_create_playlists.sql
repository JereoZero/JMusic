-- 用户自建歌单（持久化列表，区别于运行时「播放队列」）
--
-- 设计参考成熟本地音乐播放器（Apple Music / foobar2000 / Navidrome）的数据模型：
-- 歌单本身只存名称与时间；歌曲关系用独立关联表，通过 position 显式保序，
-- 并以 (playlist_id, path) 作为主键天然去重（同一首歌在歌单内只出现一次）。
-- songs 记录被删除/移出曲库时，关联行经外键 ON DELETE CASCADE 自动清理，
-- 不会像早期 hidden_songs 那样留下孤儿路径（界面计数与列表口径不一致）。
CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    -- 毫秒精度：同一秒内连续重命名/加歌也能正确排出「最近更新在前」
    created_at TIMESTAMP DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),
    updated_at TIMESTAMP DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

CREATE TABLE IF NOT EXISTS playlist_songs (
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    path TEXT NOT NULL REFERENCES songs(path) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (playlist_id, path)
);

-- 按歌单取曲目并按 position 排序（列表详情主查询）
CREATE INDEX IF NOT EXISTS idx_playlist_songs_playlist_pos
    ON playlist_songs(playlist_id, position);

-- 按歌曲路径反查（删除歌曲记录时级联查找加速）
CREATE INDEX IF NOT EXISTS idx_playlist_songs_path
    ON playlist_songs(path);
