-- 自定义歌手头像封面：记录歌手键（小写）与其选用的曲库歌曲路径；
-- 播放 / 展示歌手头像时用该歌曲的专辑封面覆盖在线歌手头像。
-- 所选歌曲被移出曲库时由外键 ON DELETE CASCADE 自动清理，回退到默认头像逻辑。
CREATE TABLE IF NOT EXISTS artist_covers (
    artist_key TEXT PRIMARY KEY NOT NULL,
    song_path TEXT NOT NULL REFERENCES songs(path) ON DELETE CASCADE
);
