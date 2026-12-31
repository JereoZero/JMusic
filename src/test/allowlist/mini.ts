import type { StaticContractAllowlistEntry } from '../staticContractTypes'

/** 5号（小窗 / Aura）名下登记的静态契约。 */
export const MINI_ALLOWLIST: readonly StaticContractAllowlistEntry[] = [
  {
    testFile: 'src/styles/__tests__/miniGlassContracts.test.ts',
    sources: [
      'src/styles/background-theme.css',
      'src/styles/performance.css',
      'src/styles/mini-popup.css',
      'src/utils/miniPopup.ts',
      'src-tauri/src/main.rs',
      'src-tauri/src/window_health.rs',
      'src/aura/AuraRoot.tsx',
      'src/aura/AuraTransitionStage.tsx',
      'src/utils/auraTransitionMotion.ts',
      'src/views/LyricsView.tsx',
      'src/styles/base/animations.css',
      'src/styles/lyrics/style2.css',
      'src/hooks/useNativeMini.ts',
      'src/hooks/useMiniTransition.ts',
      'src-tauri/src/native_mini.rs',
      'src-tauri/native/macos/JlocalNativeMini.swift',
      'src/styles/base/base.css',
      'src/styles/lyrics/apple-css.css',
      'src/styles/base/utilities.css',
    ],
    owner: '5号（小窗/Aura）',
    reviewBy: '2027-03-31',
    rationale:
      '5号第二批/第三批小窗/Aura 玻璃、转场、队列卡片、Mac 交通灯胶囊与 Mini 控制键 CSS 集中契约：保留 CSS 玻璃/降级/动效阈值与 Rust/Swift 跨文件时长、接线锚点；2027-03-31 前由 5号逐项转行为或向 9号申请续期。',
  },
]
