export interface ProFormatSwitchOption {
  id: string
  label: string
  description: string
  badge?: string
}

/** 固定顺序与后端 `PRO_FORMAT_IDS` 保持一致。 */
export const PRO_FORMAT_SWITCH_OPTIONS: readonly ProFormatSwitchOption[] = [
  {
    id: 'wma',
    label: 'WMA',
    description: 'Windows Media Audio，由 FFmpeg 后端解码',
  },
  {
    id: 'ape',
    label: 'APE',
    description: "Monkey's Audio 无损压缩，由 FFmpeg 后端解码",
  },
  {
    id: 'tak',
    label: 'TAK',
    description: 'TAK 无损压缩，由 FFmpeg 后端解码',
  },
  {
    id: 'mpc',
    label: 'MPC',
    description: 'Musepack 有损压缩，由 FFmpeg 按 gapless 样本数对齐解码',
  },
  {
    id: 'wv',
    label: 'WavPack（.wv）',
    description: '仅接管 .wv 文件；.wvc 校正文件仍按不支持格式处理',
  },
  {
    id: 'tta',
    label: 'TTA',
    description: 'True Audio 无损压缩，由 FFprobe / FFmpeg 读取标签与解码',
  },
  {
    id: 'mka',
    label: 'MKA',
    badge: '实验性',
    description:
      'Matroska 音频容器，多音轨取默认轨；seek 从头解码（长文件较慢），有损编码尾部可能补齐少量静音',
  },
  {
    id: 'ac3',
    label: 'AC-3（.ac3）',
    badge: '实验性',
    description:
      'Dolby Digital 裸流，由 FFprobe / FFmpeg 读取估算时长并解码；seek 从头解码（长文件较慢），尾部可能补齐少量静音',
  },
  {
    id: 'eac3',
    label: 'E-AC-3（.eac3）',
    badge: '实验性',
    description:
      'Dolby Digital Plus 裸流，由 FFprobe / FFmpeg 读取估算时长并解码；seek 从头解码（长文件较慢），尾部可能补齐少量静音',
  },
  {
    id: 'dts',
    label: 'DTS（.dts）',
    badge: '实验性',
    description:
      'DTS Core 裸流，由 FFprobe / FFmpeg 读取估算时长并解码；seek 从头解码（长文件较慢），尾部可能补齐少量静音',
  },
  {
    id: 'dtshd',
    label: 'DTS-HD（.dtshd）',
    badge: '实验性',
    description:
      'DTS-HD 裸流（DTSHDHDR 头部），按头部原始样本数对齐时长；seek 从头解码（长文件较慢）',
  },
]
