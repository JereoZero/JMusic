export const APP_CONFIG = {
  version: '1.10.2.6',
  repository: 'https://github.com/JereoZero/JMusic',
  releasesUrl: 'https://github.com/JereoZero/JMusic/releases',

  player: {
    defaultVolume: 0.8,
    coverCacheSize: 500,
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
    iconInactive: '#71717a',
  },
} as const
