// 音频格式常量：**本文件仅保留 AUDIO_FORMATS**。
// 当前构建支持哪些格式以 libraryStore.supportedFormats（后端能力查询）为准；
// 这里仅作为能力查询前的静态兜底，以及历史/转码工具的格式归类。
export const AUDIO_FORMATS = {
  normal: [
    'mp3',
    'flac',
    'wav',
    'ogg',
    'm4a',
    'aac',
    'alac',
    'dsd',
    'dsf',
    'dff',
    'aif',
    'aiff',
    'opus',
    'caf',
    'oga',
  ] as const,

  encrypted: [
    'ncm',
    'qmc',
    'qmc0',
    'qmc2',
    'qmc3',
    'qmc4',
    'qmc6',
    'qmc8',
    'qmcflac',
    'qmcogg',
    'mflac',
    'mflac0',
    'mgg',
    'mgg0',
    'mgg1',
    'mggl',
    'mmp4',
    'tkm',
  ] as const,

  // 历史不支持格式集合；Pro 构建是否支持由后端能力查询动态决定，不直接使用这个列表。
  unsupported: [
    'wma',
    'ape',
    'tak',
    'mpc',
    'wv',
    'wvc',
    'tta',
    'mka',
    'ac3',
    'eac3',
    'dts',
    'dtshd',
  ] as const,
} as const
