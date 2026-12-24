-- 歌单列表允许用户手动拖动调整顺序。
-- 旧数据按原有「最近更新在前」顺序回填，保证升级后视觉顺序不变；
-- 新建 / 复制 / 导入的歌单取当前最小 sort_order - 1，继续出现在列表最前。
ALTER TABLE playlists ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

UPDATE playlists SET sort_order = (
    SELECT COUNT(*)
      FROM playlists p2
     WHERE p2.updated_at > playlists.updated_at
        OR (p2.updated_at = playlists.updated_at AND p2.rowid > playlists.rowid)
);

CREATE INDEX IF NOT EXISTS idx_playlists_sort_order ON playlists(sort_order);
