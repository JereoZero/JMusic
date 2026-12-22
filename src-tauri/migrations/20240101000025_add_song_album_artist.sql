-- 专辑歌手（ALBUMARTIST / TPE2 / aART）：用于专辑聚合，避免合作歌曲按 ARTIST 被拆成独立专辑。
ALTER TABLE songs ADD COLUMN album_artist TEXT;

-- 旧记录没有 album_artist，清空 file_mtime 让下一次启动扫描重新读取一次标签并回填；
-- 只影响元数据提取，不改变喜欢 / 隐藏 / 歌单等用户数据。
UPDATE songs SET file_mtime = NULL;
