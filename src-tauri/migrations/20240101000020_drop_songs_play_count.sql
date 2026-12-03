-- 删除 songs.play_count（重复计数）。
--
-- 播放次数早就是两份存储：increment_play_count 在同一事务里同时递增
-- songs.play_count 与 play_counts.count，clear_play_history 也要同时复位。
-- 前端从未读取 songs.play_count（Song 结构体也已跳过该字段的 IPC 序列化），
-- 唯一真源保留 play_counts（count + last_played，后者还供「上次播放」兜底）。
--
-- idx_songs_play_count 已在迁移 17 删除，这里只需删列。
ALTER TABLE songs DROP COLUMN play_count;
