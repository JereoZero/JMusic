# 测试共享基础设施

本目录只放测试辅助模块，不包含生产逻辑。1A 阶段新增：

- `storeMocks.ts`：`createStoreMock(initialState)` 返回带 selector hook、`.getState()`、`.getInitialState()`、`.setState()`、`.subscribe()` 的完整 Zustand store mock。在 `vi.mock` 工厂内通过动态 `import('../test/storeMocks')` 使用，避免工厂提升时引用未初始化的顶层变量。
- `readSource.ts`：`readSource(relativePath)` / `resolveProjectPath(relativePath)` 只读读取仓库内 UTF-8 文本，拒绝绝对路径、空路径、`..` 越界和符号链接逃逸。
- `coverMocks.ts`：`createMockCoverApi(overrides?)` 提供封面单张/批量/歌手头像 API 的默认空结果 mock（只用于非封面失败路径测试；返回 plain object，overrides 浅合并，不 catch、不打印、不吞错）；`await resetCoverTestState()` 在 `beforeEach` 渲染前调用，幂等清理 coverStore、songCoverCache 与 artistAvatarCache。封面失败/错误日志断言继续用显式失败 mock 触发，不得使用默认 mock 吞掉错误。
- `tauriMocks.ts`：既有 Tauri core / toast / sonner 共享 mock。

## 静态契约测试 allowlist 规范

1. 读取生产源码做字符串/结构断言的测试，必须登记到 `src/test/allowlist/` 下对应领域文件（`components.ts` 归 1号、`interaction.ts` 归 2号、`lyrics.ts` 归 3号、`mini.ts` 归 5号、`cover.ts` 归 8号），由 `staticContractAllowlist.ts` 汇总为 `STATIC_CONTRACT_ALLOWLIST`；不要直接修改聚合入口或其他领域的登记文件。
2. 每条登记包含 `testFile`、`sources`、`owner`、`reviewBy`（YYYY-MM-DD）和 `rationale`。
3. 新静态契约测试不得绕过登记；到期前由 owner 转成行为/运行时断言，或向 9号 申请续期。
4. 1A 本批只提供 helper 与规范，不批量迁移存量静态契约测试；1B 映射表经 9号 确认后逐项登记并实施转换。
5. 源码读取必须走 `readSource.ts`，禁止在测试里手写无越界保护的 `fs.readFileSync` 路径拼接。
