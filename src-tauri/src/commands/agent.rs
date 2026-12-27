use tauri::State;

use super::common::ApiResponse;
use crate::agent_cli::AgentCliInfo;
use crate::agent_control::{
    AgentControlState, AgentControlStatus, AgentFrontendResponse, AGENT_CONTROL_SETTING_KEY,
};
use crate::database::Database;

#[tauri::command]
pub fn get_agent_control_status(
    state: State<'_, AgentControlState>,
) -> ApiResponse<AgentControlStatus> {
    ApiResponse::ok(state.status())
}

/// 返回随应用分发的 jlocal-cli 完整路径及 PATH 注册状态（只读，供 Skill 与设置页展示）。
#[tauri::command]
pub fn get_agent_cli_info(state: State<'_, AgentControlState>) -> ApiResponse<AgentCliInfo> {
    ApiResponse::ok(state.cli_info())
}

#[tauri::command]
pub async fn set_agent_control_enabled(
    enabled: bool,
    state: State<'_, AgentControlState>,
    db: State<'_, Database>,
) -> Result<ApiResponse<()>, String> {
    if !state.is_active() {
        return Err("未找到随应用分发的 jlocal-cli，本机 Agent 控制不可用".to_string());
    }
    let value = if enabled { "true" } else { "false" };
    db.set_setting(AGENT_CONTROL_SETTING_KEY, value)
        .await
        .map_err(|e| e.to_string())?;
    state.set_enabled(enabled);
    Ok(ApiResponse::ok(()))
}

/// 前端事件监听与界面桥注册完成、曲库首屏加载结束后调用，CLI 冷启动据此判断可以发命令。
#[tauri::command]
pub fn agent_control_ready(state: State<'_, AgentControlState>) -> Result<ApiResponse<()>, String> {
    state.mark_frontend_ready().map_err(|e| e.to_string())?;
    Ok(ApiResponse::ok(()))
}

/// 前端执行完白名单命令后回传结果；只接受仍在等待队列中的 request_id。
#[tauri::command]
pub async fn agent_control_respond(
    request_id: String,
    response: AgentFrontendResponse,
    state: State<'_, AgentControlState>,
) -> Result<ApiResponse<()>, String> {
    state.resolve(&request_id, response).await?;
    Ok(ApiResponse::ok(()))
}
