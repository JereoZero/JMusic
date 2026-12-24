const LYRIC_FONT_SIZE_KEY = 'jlocal:lyrics-font-size'
const DEFAULT_LYRIC_FONT_SIZE = 24
const MIN_LYRIC_FONT_SIZE = 16
const MAX_LYRIC_FONT_SIZE = 40

export { LYRIC_FONT_SIZE_KEY, DEFAULT_LYRIC_FONT_SIZE, MIN_LYRIC_FONT_SIZE, MAX_LYRIC_FONT_SIZE }

export function clampLyricFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_LYRIC_FONT_SIZE
  return Math.max(MIN_LYRIC_FONT_SIZE, Math.min(MAX_LYRIC_FONT_SIZE, Math.round(size)))
}

export function readLyricFontSize(): number {
  try {
    const raw = localStorage.getItem(LYRIC_FONT_SIZE_KEY)
    if (!raw) return DEFAULT_LYRIC_FONT_SIZE
    return clampLyricFontSize(Number(raw))
  } catch {
    return DEFAULT_LYRIC_FONT_SIZE
  }
}
