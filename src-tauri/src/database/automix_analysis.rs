use super::*;

/// 持久化在 `automix_analysis` 表里的一条分析记录。
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct StoredAutomixAnalysis {
    pub path: String,
    pub file_size: i64,
    pub file_mtime: i64,
    pub analysis_version: i64,
    pub payload: String,
}

impl Database {
    /// 一次性读取全部分析索引；调用方按文件指纹与 `analysis_version` 过滤失效项。
    pub async fn load_automix_analysis_index(
        &self,
    ) -> Result<Vec<StoredAutomixAnalysis>, DatabaseError> {
        let rows = sqlx::query_as::<_, StoredAutomixAnalysis>(
            r#"
            SELECT path, file_size, file_mtime, analysis_version, payload
            FROM automix_analysis
            ORDER BY updated_at DESC, path ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    /// 写入或覆盖单曲分析结果。
    pub async fn upsert_automix_analysis(
        &self,
        path: &str,
        file_size: i64,
        file_mtime: i64,
        analysis_version: i64,
        payload: &str,
    ) -> Result<(), DatabaseError> {
        sqlx::query(
            r#"
            INSERT INTO automix_analysis
                (path, file_size, file_mtime, analysis_version, payload, updated_at)
            VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(path) DO UPDATE SET
                file_size = excluded.file_size,
                file_mtime = excluded.file_mtime,
                analysis_version = excluded.analysis_version,
                payload = excluded.payload,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(path)
        .bind(file_size)
        .bind(file_mtime)
        .bind(analysis_version)
        .bind(payload)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// 删除单曲分析缓存（文件失效或路径失效时使用）。
    #[cfg(test)]
    pub async fn delete_automix_analysis(&self, path: &str) -> Result<(), DatabaseError> {
        sqlx::query("DELETE FROM automix_analysis WHERE path = ?")
            .bind(path)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::database::test_support::setup_db;

    #[tokio::test]
    async fn test_automix_analysis_roundtrip_and_overwrite() {
        let (db, _tmp) = setup_db().await;
        assert!(db.load_automix_analysis_index().await.unwrap().is_empty());

        db.upsert_automix_analysis("/music/a.flac", 1000, 111, 1, r#"{"bpm":128.0}"#)
            .await
            .unwrap();
        db.upsert_automix_analysis("/music/b.flac", 2000, 222, 1, r#"{"bpm":90.0}"#)
            .await
            .unwrap();

        let rows = db.load_automix_analysis_index().await.unwrap();
        assert_eq!(rows.len(), 2);
        let a = rows.iter().find(|row| row.path == "/music/a.flac").unwrap();
        assert_eq!(a.file_size, 1000);
        assert_eq!(a.file_mtime, 111);
        assert_eq!(a.analysis_version, 1);
        assert_eq!(a.payload, r#"{"bpm":128.0}"#);

        // 同路径覆盖更新，不产生重复行。
        db.upsert_automix_analysis("/music/a.flac", 1500, 333, 2, r#"{"bpm":129.0}"#)
            .await
            .unwrap();
        let rows = db.load_automix_analysis_index().await.unwrap();
        assert_eq!(rows.len(), 2);
        let a = rows.iter().find(|row| row.path == "/music/a.flac").unwrap();
        assert_eq!(a.file_size, 1500);
        assert_eq!(a.file_mtime, 333);
        assert_eq!(a.analysis_version, 2);
        assert_eq!(a.payload, r#"{"bpm":129.0}"#);

        db.delete_automix_analysis("/music/a.flac").await.unwrap();
        let rows = db.load_automix_analysis_index().await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].path, "/music/b.flac");
    }

    #[tokio::test]
    async fn test_delete_missing_automix_analysis_is_noop() {
        let (db, _tmp) = setup_db().await;
        db.delete_automix_analysis("/music/missing.flac")
            .await
            .unwrap();
        assert!(db.load_automix_analysis_index().await.unwrap().is_empty());
    }
}
