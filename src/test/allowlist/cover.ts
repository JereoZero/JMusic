import type { StaticContractAllowlistEntry } from '../staticContractTypes'

/** 8号（封面媒体）名下登记的静态契约。 */
export const COVER_ALLOWLIST: readonly StaticContractAllowlistEntry[] = [
  {
    testFile: 'src/styles/__tests__/coverMotionContracts.test.ts',
    sources: [
      'src/styles/base/utilities.css',
      'src/hooks/useCrispHoverCover.ts',
      'src/components/PlayerBar.tsx',
      'src/components/player/lyrics/LyricsDockControls.tsx',
    ],
    owner: '8号（封面媒体）',
    reviewBy: '2027-03-31',
    rationale:
      '8号第二批封面动效测试收口：保留底栏/歌词退出封面清晰缩放、设备像素对齐与左下歌曲信息固定文字的 CSS/接线静态契约；行为动画由 useCrispHoverCover.test.ts 与 PlayerBar.test.tsx 覆盖；2027-03-31 前由 8号逐项转行为或向 9号申请续期。',
  },
]
