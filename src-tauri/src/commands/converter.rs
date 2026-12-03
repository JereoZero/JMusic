//! 内部格式转换命令：刻意不在 UI 暴露入口，仅供底层/开发者调试使用。
//! 对外分发时不展示任何「解锁 / 解密」界面，避免公开提供加密格式处理入口。

use tauri::State;

use super::common::ApiResponse;
use crate::converter::{self, ConversionSummary, ConverterStatus};
use crate::database::Database;

#[tauri::command]
pub async fn get_converter_status(
    db: State<'_, Database>,
) -> Result<ApiResponse<ConverterStatus>, String> {
    match converter::get_status(db.inner()).await {
        Ok(status) => Ok(ApiResponse::ok(status)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn convert_encrypted_songs(
    db: State<'_, Database>,
    app_handle: tauri::AppHandle,
) -> Result<ApiResponse<ConversionSummary>, String> {
    match converter::run_conversion(db.inner(), &app_handle, converter::ConvertKind::Encrypted)
        .await
    {
        Ok(summary) => Ok(ApiResponse::ok(summary)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}

#[tauri::command]
pub async fn convert_unsupported_songs(
    db: State<'_, Database>,
    app_handle: tauri::AppHandle,
) -> Result<ApiResponse<ConversionSummary>, String> {
    match converter::run_conversion(db.inner(), &app_handle, converter::ConvertKind::Unsupported)
        .await
    {
        Ok(summary) => Ok(ApiResponse::ok(summary)),
        Err(e) => Ok(ApiResponse::err(e)),
    }
}
