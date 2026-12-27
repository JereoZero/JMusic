import { create } from 'zustand'
import { LRUCache } from 'lru-cache'
import { mutex } from 'async-mutex-lite'
import api from '../api'
import { setSystemMediaArtwork, usePlayerStore } from './playerStore'
import { useThemeStore } from './themeStore'
import {
  getCachedCover,
  setCachedCover,
  clearCoverCache,
  invalidateCachedCovers,
  getPendingCoverRequest,
} from '../hooks/useSongCover'
import { extractColors, NULL_COLORS } from '../utils/coverColors'
import type { AlbumColors } from '../utils/coverColors'
import { albumKeyOfSong } from '../utils/albums'
import { resolveAlbumCoverPath } from '../utils/albumCoverCache'

// 保持既有 import 路径兼容：AlbumColors / NULL_COLORS 等从 coverStore 重新导出
export type { AlbumColors } from '../utils/coverColors'
export { NULL_COLORS, COLOR_SAMPLE_SIZE } from '../utils/coverColors'

// 颜色缓存：max 30 → 200，减少频繁切歌时的重新提取
const colorCache = new LRUCache<string, AlbumColors>({ max: 200 })

async function getColors(
  songPath: string,
  coverBase64: string,
  isValid: () => boolean
): Promise<AlbumColors> {
  const result = await mutex(songPath, async () => {
    const cached = colorCache.get(songPath)
    if (cached) return cached
    const colors = await extractColors(coverBase64)
    // 代际已失效（清缓存 / 切歌）：旧结果不写 colorCache，避免污染新代际
    if (isValid()) colorCache.set(songPath, colors)
    return colors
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
 * 封面/取色加载代际：每次 `loadCoverAndColors` 入口递增。clear 或切歌后，
 * 旧代际在途的封面 / 取色结果一律静默放弃，不回写 state、缓存或系统封面。
 */
let coverLoadGeneration = 0

/**
 * 加载指定歌曲的封面和颜色，路径变化时取消旧请求。
 * 内部用 loadingPath + 代际串行化，避免快速切歌时旧请求覆盖新状态。
 */
async function loadCoverAndColors(path: string | null) {
  // 路径未变则不处理
  if (useCoverStore.getState().path === path) return
  coverLoadGeneration += 1
  const generation = coverLoadGeneration
  loadingPath = path

  // 代际未变且仍是当前路径：本次结果才允许回写
  const isValid = () => coverLoadGeneration === generation && loadingPath === path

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
  // 与列表 / 网格 / 详情共用专辑代表路径的封面与取色缓存；状态里的 path 仍保持当前歌曲实际路径
  const currentSong = usePlayerStore.getState().currentSong
  const song = currentSong && currentSong.path === path ? currentSong : null
  const cachePath = song ? resolveAlbumCoverPath(albumKeyOfSong(song), song.path) : path
  const cachedCover = getCachedCover(cachePath, 'large') ?? null
  const cachedColorsEntry = colorCache.get(cachePath)
  const cachedColors = cachedColorsEntry ?? NULL_COLORS
  // 切歌且新封面不在缓存时继续保留上一张已显示的封面，等新封面到达后再替换
  // （底栏通过 CrossfadeImage 淡入）；确认新歌无封面或停止播放时才真正清空。
  const retainedCover = cachedCover ?? (prev.path !== null ? prev.cover : null)
  const cachedXLarge = getCachedCover(cachePath, 'xlarge') ?? null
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
          .then(() => api.getSongCoverXLarge(cachePath))
          .then((xlarge) => {
            if (!isValid()) return xlarge
            if (xlarge) setCachedCover(cachePath, 'xlarge', xlarge)
            xlargeCover = xlarge
            useCoverStore.setState({ xlargeCover: xlarge })
            if (xlarge) setSystemMediaArtwork(path, xlarge)
            return xlarge
          })
          .catch(() => null)
      : null

  // 异步加载 cover（若未命中缓存）
  let cover = cachedCover
  if (!cover) {
    // #10 修复：先检查是否已有同一尺寸的 in-flight 请求，避免双倍请求
    const pending = getPendingCoverRequest(cachePath, 'large')
    try {
      cover = pending ? await pending : await api.getSongCoverLarge(cachePath)
    } catch {
      cover = null
    }
    // 代际已失效：旧结果不写缓存 / state / 系统封面，直接放弃
    if (!isValid()) return
    if (cover) setCachedCover(cachePath, 'large', cover)
    useCoverStore.setState({ cover, isLoading: false })
    // 若 512px 已先到，不要退回 200px 覆盖；否则立即用 200px 让系统小组件先显示专辑图
    setSystemMediaArtwork(path, xlargeCover ?? cover)
  }
  void xlargeTask

  // 提取颜色（若未命中缓存）；没有封面时也标记已解析，让展示层可以平滑回到默认底色
  if (cover && !cachedColorsEntry) {
    const colors = await getColors(cachePath, cover, isValid)
    if (!isValid()) return
    useCoverStore.setState({ colors, colorsPath: path })
  } else if (!cover && isValid()) {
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
  // 以初始化时已存在的 currentSong 作为基线：启动即 Mini 会先恢复播放状态再初始化封面 store，
  // 不能只等后续播放状态变化才加载首屏封面与取色。
  let lastPath: string | null = usePlayerStore.getState().currentSong?.path ?? null
  // 订阅 currentSong 变化（zustand subscribe 默认订阅整个 state，需自行比较）
  unsubscribePlayer = usePlayerStore.subscribe((state) => {
    const newPath = state.currentSong?.path ?? null
    if (newPath !== lastPath) {
      lastPath = newPath
      void loadCoverAndColors(newPath)
    }
  })
  if (lastPath !== null) {
    void loadCoverAndColors(lastPath)
  }
}

export function clearCoverStoreCache() {
  // 递增代际并重置 loadingPath：清缓存前发出的旧在途请求随后到达时一律放弃
  coverLoadGeneration += 1
  loadingPath = null
  clearCoverCache()
  colorCache.clear()
  // #2 修复：重置 path，否则 loadCoverAndColors 开头的 path===path 检查会跳过重载
  useCoverStore.setState({
    path: null,
    cover: null,
    xlargeCover: null,
    colors: NULL_COLORS,
    colorsPath: null,
    isLoading: false,
  })
}

/**
 * 按路径精确失效封面、取色缓存与当前歌曲封面状态（刷新选中歌曲 / 删除 / 路径迁移）：
 * 仅清理给定路径的 UI 封面缓存、颜色缓存；未涉及的歌曲封面与在途请求保持有效。
 * 若失效路径正好是当前播放/加载中的歌曲，则重置当前状态并递增代际，
 * 由调用方随后调用 reloadCurrentCover() 重新加载新封面。
 */
export function invalidateCoverStoreCacheForPaths(paths: Iterable<string>) {
  const targets = new Set<string>()
  for (const path of paths) {
    if (path) targets.add(path)
  }
  if (targets.size === 0) return

  // 当前歌曲可能通过专辑代表路径共享封面缓存，失效代表路径时同样需要重置并重载
  const currentPath = useCoverStore.getState().path
  const currentSong = usePlayerStore.getState().currentSong
  const currentAlbumKey = currentSong?.path === currentPath ? albumKeyOfSong(currentSong) : null
  const currentCachePath =
    currentAlbumKey && currentSong
      ? resolveAlbumCoverPath(currentAlbumKey, currentSong.path)
      : undefined
  const affectsCurrent =
    (currentPath !== null && targets.has(currentPath)) ||
    (loadingPath !== null && targets.has(loadingPath)) ||
    (currentCachePath !== undefined && targets.has(currentCachePath))

  invalidateCachedCovers(targets)
  for (const path of targets) colorCache.delete(path)

  if (!affectsCurrent) return

  coverLoadGeneration += 1
  loadingPath = null
  useCoverStore.setState({
    path: null,
    cover: null,
    xlargeCover: null,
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
