import { create } from 'zustand'
import { LRUCache } from 'lru-cache'
import { mutex } from 'async-mutex-lite'
import { colord } from 'colord'
import api from '../api'
import { setSystemMediaArtwork, usePlayerStore } from './playerStore'
import { useThemeStore } from './themeStore'
import { vividAccent } from '../config/themes'
import {
  getCachedCover,
  setCachedCover,
  clearCoverCache,
  getPendingCoverRequest,
} from '../hooks/useSongCover'

export interface AlbumColors {
  lyrics: string | null
  playerBar: string | null
  main: string | null
  sidebar: string | null
  /** 「亮而纯」的强调色：供主题色的「随专辑」模式使用；灰阶封面为 null */
  accent: string | null
}

const NULL_COLORS: AlbumColors = {
  lyrics: null,
  playerBar: null,
  main: null,
  sidebar: null,
  accent: null,
}

// 颜色缓存：max 30 → 200，减少频繁切歌时的重新提取
const colorCache = new LRUCache<string, AlbumColors>({ max: 200 })

/** 取色前先缩到 64×64：colorthief 的像素遍历/量化开销与像素数成正比，小图足够代表主色 */
const COLOR_SAMPLE_SIZE = 64

function buildColorSample(img: HTMLImageElement): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const width = img.naturalWidth || img.width
  const height = img.naturalHeight || img.height
  if (!width || !height) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = COLOR_SAMPLE_SIZE
    canvas.height = COLOR_SAMPLE_SIZE
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const crop = Math.min(width, height)
    const sx = (width - crop) / 2
    const sy = (height - crop) / 2
    ctx.drawImage(img, sx, sy, crop, crop, 0, 0, COLOR_SAMPLE_SIZE, COLOR_SAMPLE_SIZE)
    return canvas
  } catch {
    return null
  }
}

async function extractColors(coverBase64: string): Promise<AlbumColors> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = async () => {
      try {
        // colorthief（35.7KB）仅在这里用到，取色发生在**切歌之后**，
        // 动态 import 让它不进首屏 main chunk
        const { getColor } = await import('colorthief')
        const color = await getColor(buildColorSample(img) ?? img)
        if (!color) {
          resolve(NULL_COLORS)
          return
        }
        const { r, g, b } = color.rgb()
        const { h, s } = colord({ r, g, b }).toHsl()
        resolve({
          lyrics: colord({ h, s, l: 12 }).toHex(),
          playerBar: colord({ h, s, l: 7 }).toHex(),
          main: colord({ h, s, l: 10 }).toHex(),
          sidebar: colord({ h, s, l: 9 }).toHex(),
          accent: vividAccent(h, s),
        })
      } catch {
        resolve(NULL_COLORS)
      }
    }
    img.onerror = () => resolve(NULL_COLORS)
    img.crossOrigin = 'anonymous'
    img.src = `data:image/jpeg;base64,${coverBase64}`
  })
}

async function getColors(songPath: string, coverBase64: string): Promise<AlbumColors> {
  const result = await mutex(songPath, async () => {
    const cached = colorCache.get(songPath)
    if (cached) return cached
    try {
      const colors = await extractColors(coverBase64)
      colorCache.set(songPath, colors)
      return colors
    } catch {
      return NULL_COLORS
    }
  })
  return result ?? NULL_COLORS
}

interface CoverState {
  path: string | null
  cover: string | null
  /** 512px 高清封面：统一由 coverStore 持有，MainBackground 直接读取，避免重复 hook 订阅 */
  xlargeCover: string | null
  colors: AlbumColors
  /** 当前 colors 已解析完成对应的歌曲路径；null 表示还在加载 / 尚未取色（用于歌词页平滑过渡时保留旧色） */
  colorsPath: string | null
  isLoading: boolean
}

export const useCoverStore = create<CoverState>(() => ({
  path: null,
  cover: null,
  xlargeCover: null,
  colors: NULL_COLORS,
  colorsPath: null,
  isLoading: false,
}))

// 主题色的「随专辑」模式要跟着封面主色走：accent 变化时同步进 themeStore，
// 由 themeStore 决定是否采纳（只在选中 adaptive 时才生效）。
// 切歌瞬间新歌颜色尚未解析（colorsPath === null）时保留上一首的强调色，
// 避免主题色短暂回退到默认蓝，造成 Logo / 主题色闪蓝一下。
useCoverStore.subscribe((state, prev) => {
  if (state.colorsPath === null) {
    if (state.path === null) useThemeStore.getState().setAdaptiveColor(null)
    return
  }
  if (state.colorsPath !== prev.colorsPath || state.colors.accent !== prev.colors.accent) {
    useThemeStore.getState().setAdaptiveColor(state.colors.accent)
  }
})

let loadingPath: string | null = null

/**
 * 加载指定歌曲的封面和颜色，路径变化时取消旧请求。
 * 内部用 loadingPath 串行化，避免快速切歌时旧请求覆盖新状态。
 */
async function loadCoverAndColors(path: string | null) {
  // 路径未变则不处理
  if (useCoverStore.getState().path === path) return
  loadingPath = path

  if (!path) {
    setSystemMediaArtwork(null, null)
    useCoverStore.setState({
      path: null,
      cover: null,
      xlargeCover: null,
      colors: NULL_COLORS,
      colorsPath: null,
      isLoading: false,
    })
    return
  }

  // 同步设置 path + 命中缓存的 cover/colors（避免切歌瞬间闪烁旧色）
  // 用 large 尺寸：播放器封面与背景取色需要 200px 的图（列表行内用的是 112px）
  const prev = useCoverStore.getState()
  const cachedCover = getCachedCover(path, 'large') ?? null
  const cachedColorsEntry = colorCache.get(path)
  const cachedColors = cachedColorsEntry ?? NULL_COLORS
  // 切歌且新封面不在缓存时继续保留上一张已显示的封面，等新封面到达后再替换
  // （底栏通过 CrossfadeImage 淡入）；确认新歌无封面或停止播放时才真正清空。
  const retainedCover = cachedCover ?? (prev.path !== null ? prev.cover : null)
  const cachedXLarge = getCachedCover(path, 'xlarge') ?? null
  const retainedXLarge = cachedXLarge ?? (prev.path !== null ? prev.xlargeCover : null)
  useCoverStore.setState({
    path,
    cover: retainedCover,
    xlargeCover: retainedXLarge,
    colors: cachedColors,
    colorsPath: cachedColorsEntry ? path : null,
    isLoading: !cachedCover,
  })

  // 系统「正在播放」封面：优先 512px 高清图；缓存命中时直接写最终图，避免 200px → 512px 二次闪变
  if (cachedXLarge) {
    setSystemMediaArtwork(path, cachedXLarge)
  } else if (cachedCover) {
    setSystemMediaArtwork(path, cachedCover)
  } else {
    // 切歌时立刻清掉上一首封面，等新封面到达后再写入（原生侧会先显示正常尺寸的 App Logo 兜底）
    setSystemMediaArtwork(path, null)
  }

  // 512px 与 200px 并行请求：哪一个先回来就先用哪一个更新系统「正在播放」，不再串行等两次 IPC
  let xlargeCover: string | null = cachedXLarge
  const xlargeTask =
    !cachedXLarge && typeof api.getSongCoverXLarge === 'function'
      ? Promise.resolve()
          .then(() => api.getSongCoverXLarge(path))
          .then((xlarge) => {
            if (xlarge) setCachedCover(path, 'xlarge', xlarge)
            if (loadingPath === path) {
              xlargeCover = xlarge
              useCoverStore.setState({ xlargeCover: xlarge })
              if (xlarge) setSystemMediaArtwork(path, xlarge)
            }
            return xlarge
          })
          .catch(() => null)
      : null

  // 异步加载 cover（若未命中缓存）
  let cover = cachedCover
  if (!cover) {
    // #10 修复：先检查是否已有同一尺寸的 in-flight 请求，避免双倍请求
    const pending = getPendingCoverRequest(path, 'large')
    try {
      cover = pending ? await pending : await api.getSongCoverLarge(path)
    } catch {
      cover = null
    }
    // #5 修复：先入缓存再判断是否丢弃，避免 A→B→A 时重复请求
    if (cover) setCachedCover(path, 'large', cover)
    // 路径已变化，放弃结果（不 setState，但封面已入缓存供下次命中）
    if (loadingPath !== path) return
    useCoverStore.setState({ cover, isLoading: false })
    // 若 512px 已先到，不要退回 200px 覆盖；否则立即用 200px 让系统小组件先显示专辑图
    setSystemMediaArtwork(path, xlargeCover ?? cover)
  }
  void xlargeTask

  // 提取颜色（若未命中缓存）；没有封面时也标记已解析，让展示层可以平滑回到默认底色
  if (cover && !cachedColorsEntry) {
    const colors = await getColors(path, cover)
    if (loadingPath !== path) return
    useCoverStore.setState({ colors, colorsPath: path })
  } else if (!cover && loadingPath === path) {
    useCoverStore.setState({ colorsPath: path })
  }
}

let unsubscribePlayer: (() => void) | null = null

/**
 * 初始化 coverStore：订阅 playerStore.currentSong 变化。
 * 应在 App 初始化时调用一次。
 */
export function initCoverStore() {
  if (unsubscribePlayer) return
  // 订阅 currentSong 变化（zustand subscribe 默认订阅整个 state，需自行比较）
  let lastPath: string | null = null
  unsubscribePlayer = usePlayerStore.subscribe((state) => {
    const newPath = state.currentSong?.path ?? null
    if (newPath !== lastPath) {
      lastPath = newPath
      void loadCoverAndColors(newPath)
    }
  })
}

export function clearCoverStoreCache() {
  clearCoverCache()
  colorCache.clear()
  // #2 修复：重置 path，否则 loadCoverAndColors 开头的 path===path 检查会跳过重载
  useCoverStore.setState({
    path: null,
    cover: null,
    colors: NULL_COLORS,
    colorsPath: null,
    isLoading: false,
  })
}

/**
 * #3 修复：rescan 后重新加载当前歌曲的封面和颜色。
 * clearCoverStoreCache 重置了 path，但 currentSong 未变不会触发订阅，需手动重载。
 */
export function reloadCurrentCover() {
  const currentPath = usePlayerStore.getState().currentSong?.path ?? null
  void loadCoverAndColors(currentPath)
}

// #1 修复：HMR 时取消旧订阅，避免泄漏（与 playerStore/useSongCover 的 HMR 清理一致）
if ((import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot) {
  ;(import.meta as unknown as { hot: { dispose: (cb: () => void) => void } }).hot.dispose(() => {
    if (unsubscribePlayer) {
      unsubscribePlayer()
      unsubscribePlayer = null
    }
  })
}
