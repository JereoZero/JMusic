/**
 * 本机 Agent 控制 / Agent CLI / Skill 的临时总开关。
 *
 * 当前阶段按用户要求停用并停止开发：Agent 设置页、界面桥接、Agent Skill 与 CLI
 * 入口均不向用户暴露，Rust 控制服务不启动、Agent 命令不注册、jlocal-cli 不构建。
 * 后续功能开发不必再为兼容 CLI / Skill 控制增加边界、文案或测试。
 *
 * 恢复时需同步：
 * 1. 将本开关改为 true；
 * 2. 恢复 src/editions/pro/agentBridge.ts 与 src/editions/pro/agentSettings.tsx 的转发；
 * 3. 恢复 src-tauri/Cargo.toml 的 jlocal-cli [[bin]]（autobins 保持 false，显式声明两个 bin）；
 * 4. 将 src-tauri/suspended/jlocal-cli.rs 移回 src-tauri/src/bin/jlocal-cli.rs；
 * 5. 恢复 src-tauri/src/main.rs 的 agent_cli / agent_control 模块、初始化、命令注册、退出清理，
 *    以及 src-tauri/src/commands/mod.rs 的 agent 模块导出；
 * 6. 恢复 README、版本历史、设置页介绍/功能提示词与相关测试断言。
 */
export const AGENT_CONTROL_ENABLED = false
