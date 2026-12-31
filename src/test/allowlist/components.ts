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
]
