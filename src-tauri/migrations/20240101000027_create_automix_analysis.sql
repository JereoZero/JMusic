-- AutoMix / 制作人模式分析结果持久化索引。
-- 按路径缓存完整 TrackAnalysis（BPM、置信度、拍点相位、强拍/乐句信息），
-- 用文件大小 + mtime(ms) 校验失效；分析模型字段变化时递增 analysis_version 使其自然失效。
CREATE TABLE IF NOT EXISTS automix_analysis (
    path TEXT PRIMARY KEY,
    file_size INTEGER NOT NULL,
    file_mtime INTEGER NOT NULL,
    analysis_version INTEGER NOT NULL,
    payload TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_automix_analysis_updated_at ON automix_analysis(updated_at);