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
]
