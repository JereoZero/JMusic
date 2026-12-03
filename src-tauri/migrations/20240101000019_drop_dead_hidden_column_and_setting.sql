-- 清理死列与死设置行。
--
-- hidden_songs.is_auto_hidden：迁移 14 引入 unhidden_overrides 后，
-- 「是否自动隐藏」的语义完全由 hidden_songs 是否存在 + unhidden_overrides 决定，
-- 该列只写不读（全后端 grep 无任何 SELECT）。删列减少每次隐藏写入的字段。
--
-- settings.play_mode：播放模式存前端 zustand-persist，后端零读取；
-- 迁移 18 已清掉 theme/volume/language 等，这里补上遗漏的 play_mode。
ALTER TABLE hidden_songs DROP COLUMN is_auto_hidden;

DELETE FROM settings WHERE key = 'play_mode';
