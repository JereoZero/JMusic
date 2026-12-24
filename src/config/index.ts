export const APP_CONFIG = {
  version: '1.7.1.10',
  repository: 'https://github.com/JereoZero/JMusic',
  releasesUrl: 'https://github.com/JereoZero/JMusic/releases',

  player: {
    defaultVolume: 0.8,
    coverCacheSize: 200,
    coverCacheTTL: 1000 * 60 * 60,
    volumeStep: 0.1,
    volumeWheelStep: 0.005,
    seekStepSecs: 5,
    seekWheelStepSecs: 0.5,
  },

  ui: {
    logFetchLimit: 100,
    historyFetchLimit: 100,
    songItemHeight: 56,
    virtualizerOverscan: 8,
  },

  theme: {
    iconInactive: '#71717a',
  },
} as const
