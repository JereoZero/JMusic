import { AUDIO_FORMATS } from '../constants'

/** 后端扫描器为无法解析/播放的隐藏占位歌曲写入的固定字段值（与 constants.rs 保持一致）。 */
export const UNSUPPORTED_PLACEHOLDER_ARTIST = '无法播放'
export const UNSUPPORTED_PLACEHOLDER_ALBUM = '不支持的格式'

/**
 * 后端能力查询未完成或不可用时的静态兜底集合：
 * 标准构建支持的曲库格式 + 加密格式。Pro 专属格式由后端能力查询动态加入。
 */
export const DEFAULT_SUPPORTED_EXTENSIONS: ReadonlySet<string> = new Set<string>([
  ...AUDIO_FORMATS.normal,
  ...AUDIO_FORMATS.encrypted,
])

/** 把后端返回的扩展名列表规范化为小写、不带点、去重的集合。 */
export function normalizeSupportedExtensions(extensions: readonly unknown[]): Set<string> {
  const normalized = new Set<string>()
  for (const raw of extensions) {
    if (typeof raw !== 'string') continue
    const ext = raw.trim().toLowerCase().replace(/^\./, '')
    if (ext) normalized.add(ext)
  }
  return normalized
}

/** 判断歌曲路径的扩展名是否在当前构建支持集合内。 */
export function isSupportedAudioPath(path: string, supported: ReadonlySet<string>): boolean {
  const ext = path.toLowerCase().split('.').pop()
  return ext ? supported.has(ext) : false
}

/**
 * 扫描占位记录的「无法播放 / 不支持的格式」标记：例如 QMC 加密占位、NCM 解析失败占位。
 * 即使扩展名属于可播放集合，这类占位歌曲在隐藏列表中也必须标注「格式不支持」。
 */
export function isUnsupportedPlaceholderSong(
  artist: string | undefined,
  album: string | undefined
) {
  return artist === UNSUPPORTED_PLACEHOLDER_ARTIST && album === UNSUPPORTED_PLACEHOLDER_ALBUM
}
