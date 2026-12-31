import type { StaticContractAllowlistEntry } from '../staticContractTypes'

/** 1号（组件 / 架构）名下登记的静态契约。 */
export const COMPONENTS_ALLOWLIST: readonly StaticContractAllowlistEntry[] = [
  {
    testFile: 'src/styles/__tests__/motionCssContracts.test.ts',
    sources: [
      'src/styles/base/animations.css',
      'src/styles/settings.css',
      'src/App.tsx',
      'src/components/DropImportOverlay.tsx',
      'src/components/albums/EntityDetail.tsx',
      'src/components/playlist/PlaylistDetail.tsx',
      'src/components/player/QueueFilterBar.tsx',
      'src/components/settings/UiScaleSection.tsx',
      'src/hooks/useSkeletonCrossfade.ts',
      'src/components/SongList.tsx',
      'src/views/albums/AlbumsGridPane.tsx',
    ],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '1B 非活跃样式测试集中契约：保留 CSS 动效/降级/性能规则与少量无 DOM 覆盖的接线锚点；2027-03-31 前由 1号逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/componentStyleContracts.test.ts',
    sources: [
      'src/styles/base/base.css',
      'src/styles/base/animations.css',
      'src/styles/base/utilities.css',
      'src/styles/background-theme.css',
      'src/styles/sidebar.css',
      'src/styles/performance.css',
      'src/components/Sidebar.tsx',
      'src/components/player/QueueMoreMenu.tsx',
      'src/components/player/LyricsFontMenu.tsx',
      'src/components/settings/ThemeColorSection.tsx',
      'src/aura/mini/AuraSongContextMenu.tsx',
    ],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '第三阶段组件/样式静态契约收口：集中无法由 jsdom 布局验证的 CSS 数值、动效时序与少量无 DOM 覆盖的退场/主题遮罩接线；顶栏对齐、播放全部、底栏/侧栏背景、Logo 遮罩与正在播放行已保留 DOM/行为断言；2027-03-31 前由 1号逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/views/__tests__/TailwindCompat.test.ts',
    sources: ['src/views', 'src/components'],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '架构配置静态契约：Tailwind v3→v4 迁移后禁止尺度/语义变化 utility、旧别名与歌词非标准透明度修饰类回流。测试保留目录巡检，递归扫描 src/views 与 src/components 下非测试 TS/TSX（排除 player/miniPopup 等专域）；jsdom 不运行真实 Tailwind 编译与层叠，无法运行时化，故登记扫描根目录并说明原因；2027-03-31 前由 1号评估转构建产物检查或申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/tailwindLayers.test.ts',
    sources: ['src/styles/base/tokens.css'],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '架构配置静态契约：用 postcss 解析 tokens.css，确认全局 * margin/padding 重置位于 @layer base，避免压过 Tailwind 工具类；jsdom 无真实级联层解析，保留源码结构断言；2027-03-31 前由 1号评估转构建产物/运行时检查或申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/tailwindV4Compat.test.ts',
    sources: ['src/styles/tailwind.css'],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '架构配置静态契约：确认 Tailwind v4 入口的 theme/preflight/utilities 级联层与 source(none) 配置，以及 v3 默认边框色、按钮光标和 placeholder 颜色兼容规则；需真实 Tailwind 构建才能运行时验证，保留源码契约；2027-03-31 前由 1号评估转构建产物检查或申请续期。',
  },
  {
    testFile: 'src/config/__tests__/editionBuildConfig.test.ts',
    sources: [
      'tsconfig.base.json',
      'tsconfig.json',
      'tsconfig.pro.json',
      'tsconfig.aura.json',
      'vite.config.ts',
      'vitest.config.ts',
      'package.json',
      'src-tauri/tauri.aura.conf.json',
      'src-tauri/tauri.pro.conf.json',
      'scripts/windows-fast-build.ps1',
    ],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '架构配置静态契约：校验 standard/Pro/Aura 的 tsconfig 别名与 include/exclude、Vite/Vitest 共享 editionAliases、package 门禁脚本以及 Tauri/快速构建配置一致性；resolveAppEdition 等纯逻辑已由运行时断言覆盖，跨 JSON/脚本构建配置只能静态核对；2027-03-31 前由 1号继续运行时化局部或向 9号申请续期。',
  },
]
