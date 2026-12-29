import type { VersionEntry } from './types'

export const VERSION_HISTORY_V1_15: VersionEntry[] = [
  {
    version: 'v1.15.0',
    date: '2026-12-29',
    changes: [
      '歌词 6 定稿：6 系列收敛为唯一正式歌词 6（标准版 / Pro 共用），背景行采用 6.8° 轻 3D 后仰，当前行按 3 字连续过渡带逐字扶正，配合 114° 斜扫光与字顶微涌；移除进度条下方字号加减与快捷操作区，旧 6 子档偏好自动迁移为正式样式',
      'Windows Mini：修复返回键与喜欢键被缩放热区遮挡的问题，悬停与点击反馈恢复',
      'Aura (Beta)：空曲库首次启动时在 Mini 中提供「选择音乐文件夹」入口，选择后自动扫描并播放本地音乐；已有曲库时提供「播放本地音乐」入口；应用显示名统一为「Aura (Beta)」',
    ],
  },
]

export const VERSION_HISTORY_EN_V1_15: VersionEntry[] = [
  {
    version: 'v1.15.0',
    date: '2026-12-29',
    changes: [
      'Lyrics Style 6 finalized: all Style 6 variants converge into the single official Style 6 (shared by Standard and Pro), with a 6.8° light 3D recline for background lines, a 3-character continuous transition band that straightens each current character, a 114° diagonal sweep and a subtle top-edge bloom; the font-size and shortcut controls under the progress bar are removed, and old Style 6 sub-variant preferences migrate automatically',
      'Windows Mini: fixed the Return and Like buttons being blocked by the resize hot zone so hover and click feedback work again',
      'Aura (Beta): empty libraries now show a Choose Music Folder action in Mini on first launch and start playing local music after selection; libraries with music get a direct Play Local Music action; the app display name is unified as Aura (Beta)',
    ],
  },
]
