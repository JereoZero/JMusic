-- 自定义歌单封面：保存歌单内一首歌曲的路径作为封面代表曲目；为空时回退到歌单首曲封面。
-- 不建外键：歌曲被移出歌单 / 删除后由查询回退首曲，并在移除时清理失效值。
ALTER TABLE playlists ADD COLUMN cover_song_path TEXT;
