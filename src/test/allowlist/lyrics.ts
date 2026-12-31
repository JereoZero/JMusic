import type { StaticContractAllowlistEntry } from '../staticContractTypes'

/** 3号（歌词）名下登记的静态契约。 */
export const LYRICS_ALLOWLIST: readonly StaticContractAllowlistEntry[] = [
  {
    testFile: 'src/styles/__tests__/lyricsStyleContracts.test.ts',
    sources: [
      'src/styles/index.css',
      'src/styles/lyrics/common.css',
      'src/styles/lyrics/style4.css',
      'src/styles/base/base.css',
      'src/components/player/LyricsWindowsImmersive.tsx',
      'src/styles/lyrics/apple-css.css',
      'src/styles/lyrics/apple-token.css',
      'src/views/LyricsView.tsx',
    ],
    owner: '3号（歌词）',
    reviewBy: '2027-03-31',
    rationale:
      '3号第二批歌词样式集中契约：保留顶部控件/11-12 视觉分叉与 Apple 6/7 号 CSS 视觉/动效规则及少量无 DOM 覆盖的接线锚点（Windows fx 槽位、LyricsView 字号控件类）；2027-03-31 前由 3号逐项转行为或向 9号申请续期。',
  },
]
