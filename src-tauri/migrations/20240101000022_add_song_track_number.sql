-- 歌曲元数据中的曲目号（专辑内序号），用于专辑内曲序排序。
-- 标签缺失时由扫描器尝试从文件名前缀（如 "01 - 晴天"）解析，仍缺失则为 NULL。
ALTER TABLE songs ADD COLUMN track_number INTEGER;
