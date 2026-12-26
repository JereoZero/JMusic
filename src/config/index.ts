export const APP_CONFIG = {
  version: '1.10.2.7',
  repository: 'https://github.com/JereoZero/JMusic',
  releasesUrl: 'https://github.com/JereoZero/JMusic/releases',

  player: {
    defaultVolume: 0.8,
    /**
     * 封面内存缓存按 base64 字符总量限额（不是条目数）：
     * 旧版 500 条跨尺寸共享，大曲库滚动一轮就会把列表小图标和专辑 512px 大图互相挤掉，
     * 回滚/重进界面只能重新 IPC 读取，出现「加载一下」。96MB 可同时容纳约 700+ 首小图
     * 与数百张专辑/歌手大图，同时仍对超大曲库有明确上限。
     */
    coverCacheMaxBytes: 96 * 1024 * 1024,
    coverCacheTTL: 1000 * 60 * 60,
    volumeStep: 0.1,
    volumeWheelStep: 0.005,
    seekStepSecs: 5,
    seekWheelStepSecs: 0.5,
  },

  ui: {
    logFetchLimit: 500,
    historyFetchLimit: 100,
    songItemHeight: 64,
    virtualizerOverscan: 8,
    /** 「正在播放」定位高亮持续时长（需略长于 CSS 定位动画） */
    locateHighlightMs: 2400,
  },

  theme: {
    // 未激活图标：比原 #71717a 更亮一档（zinc-400），避免底栏爱心等图标显得过灰
    iconInactive: '#a1a1aa',
  },
} as const
