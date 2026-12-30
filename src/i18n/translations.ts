import { AUTOMIX_EN_TEXT } from '@automix-translations'

/**
 * English UI dictionary.
 *
 * The app is authored in Chinese; keys are the exact Chinese UI copy so the
 * dictionary stays readable next to the source strings. Dynamic sentences are
 * handled by EN_PATTERNS below. Long historical release notes are intentionally
 * left untranslated.
 */

import { EN_TEXT_COMMON } from './translationData/common'
import { EN_TEXT_SETTINGS_ADVANCED } from './translationData/settingsAdvanced'
import { EN_TEXT_SETTINGS_GENERAL } from './translationData/settingsGeneral'
import { EN_TEXT_VIEWS } from './translationData/views'

export const EN_TEXT: Record<string, string> = {
  ...EN_TEXT_COMMON,
  ...EN_TEXT_VIEWS,
  ...EN_TEXT_SETTINGS_GENERAL,
  ...EN_TEXT_SETTINGS_ADVANCED,
  ...AUTOMIX_EN_TEXT,
  界面: 'Interface',
  偏好设置: 'Preferences',
  内容与更新: 'Content & updates',
  'Pro 工具': 'Pro tools',
  关于与帮助: 'About & help',
  标准版: 'Standard',
  'Pro 版': 'Pro',
  '音乐文件夹、日常偏好与曲库维护': 'Music folders, preferences & library maintenance',
  '背景主题、主题色与界面缩放': 'Background theme, accent color & interface scale',
  '播放方式、输出设备与 AutoMix 自动混音':
    'Playback options, output device & AutoMix',
  '版本检查、AI 更新、数据保护与版本历史':
    'Version check, AI updates, data protection & version history',
  '应用信息、项目地址与使用指南': 'App info, repository & user guide',
  '本机 Agent 控制与 Skill': 'Local Agent control & Skill',
  '开发者模式、隐藏功能、缓存与诊断': 'Developer mode, hidden features, cache & diagnostics',
  自动切歌失败: 'Automatic track change failed',
}

export interface TextPattern {
  re: RegExp
  to: string | ((match: RegExpMatchArray) => string)
}

/** Dynamic UI sentences (counts, quoted song/playlist names, etc.). */
export const EN_PATTERNS: TextPattern[] = [
  { re: /^1\s*首$/, to: '1 song' },
  { re: /^(\d+)\s*首$/, to: '$1 songs' },
  { re: /^1\s*张专辑$/, to: '1 album' },
  { re: /^(\d+)\s*张专辑$/, to: '$1 albums' },
  { re: /^(\d+)\s*个$/, to: '$1 playlists' },
  { re: /^(\d+)\s*位$/, to: '$1 artists' },
  { re: /^共\s*(\d+)\s*首$/, to: '$1 songs' },
  { re: /^(\d+)\s*张专辑$/, to: '$1 albums' },
  { re: /^(\d+)\s*个歌单$/, to: '$1 playlists' },
  { re: /^(\d+)\s*条$/, to: '$1 entries' },
  { re: /^共\s*(\d+)\s*条$/, to: '$1 entries' },
  { re: /^已选\s*(\d+)\s*首$/, to: '$1 selected' },
  { re: /^匹配\s*(\d+)\s*\/\s*共\s*(\d+)\s*首$/, to: '$1 of $2 songs' },
  { re: /^查看歌手\s*[「『"]?(.+?)[」』"]?$/, to: (m) => `View artist ${m[1]}` },
  { re: /^查看专辑\s*[「『"]?(.+?)[」』"]?$/, to: (m) => `View album ${m[1]}` },
  { re: /^查看歌单\s*[「『"]?(.+?)[」』"]?$/, to: (m) => `View playlist ${m[1]}` },
  { re: /^查看歌手 (.+) 的全部歌曲$/, to: (m) => `View all songs by ${m[1]}` },
  { re: /^查看歌手 (.+) 的专辑$/, to: (m) => `View albums by ${m[1]}` },
  { re: /^查看 (.+) 的专辑$/, to: (m) => `View albums by ${m[1]}` },
  { re: /^播放\s*(.+?)（封面）$/, to: (m) => `Play ${m[1]} (cover)` },
  { re: /^播放\s*(.+)$/, to: (m) => `Play ${m[1]}` },
  { re: /^暂停\s*(.+)$/, to: (m) => `Pause ${m[1]}` },
  { re: /^选择「(.+)」$/, to: (m) => `Select "${m[1]}"` },
  { re: /^取消选择「(.+)」$/, to: (m) => `Deselect "${m[1]}"` },
  { re: /^把「(.+)」加入歌单$/, to: (m) => `Add "${m[1]}" to playlist` },
  { re: /^把「(.+)」从队列移除$/, to: (m) => `Remove "${m[1]}" from queue` },
  { re: /^删除歌单「(.+)」？$/, to: (m) => `Delete playlist "${m[1]}"?` },
  {
    re: /^歌单内的 (\d+) 首歌曲不会从曲库删除，仅移除歌单记录。$/,
    to: (m) => `${m[1]} songs will be removed from the playlist but kept in your library.`,
  },
  { re: /^已添加 (\d+) 首到播放队列$/, to: (m) => `Added ${m[1]} songs to the queue` },
  { re: /^已将 (\d+) 首加入歌单「(.+)」$/, to: (m) => `Added ${m[1]} songs to playlist "${m[2]}"` },
  {
    re: /^已将 (\d+) 首添加到歌单「(.+)」$/,
    to: (m) => `Added ${m[1]} songs to playlist "${m[2]}"`,
  },
  { re: /^已将 (\d+) 首添加到「我喜欢」$/, to: (m) => `Added ${m[1]} songs to Liked` },
  {
    re: /^已添加 (\d+) 首到「我喜欢」，(\d+) 首已喜欢$/,
    to: (m) => `Added ${m[1]} to Liked; ${m[2]} were already liked`,
  },
  { re: /^已从歌单移除 (\d+) 首$/, to: (m) => `Removed ${m[1]} songs from the playlist` },
  { re: /^已恢复 (\d+) 首歌曲$/, to: (m) => `Restored ${m[1]} songs` },
  { re: /^已清空接下来 (\d+) 首$/, to: (m) => `Cleared the next ${m[1]} songs` },
  {
    re: /^已仅保留当前歌曲（移除 (\d+) 首）$/,
    to: (m) => `Kept only the current song (removed ${m[1]})`,
  },
  { re: /^已清空 (\d+) 首隐藏歌曲$/, to: (m) => `Cleared ${m[1]} hidden songs` },
  { re: /^已复制为「(.+)」$/, to: (m) => `Duplicated as "${m[1]}"` },
  {
    re: /^已将「(.+)」的头像更换为《(.+)》封面$/,
    to: (m) => `Changed ${m[1]}’s avatar to the cover of "${m[2]}"`,
  },
  {
    re: /^用《(.+)》的专辑封面作为歌手头像$/,
    to: (m) => `Use the album cover of "${m[1]}" as the artist avatar`,
  },
  {
    re: /^用「(.+)」的封面作为歌单封面$/,
    to: (m) => `Use the cover of "${m[1]}" for this playlist`,
  },
  { re: /^已切换歌单封面为「(.+)」$/, to: (m) => `Playlist cover changed to "${m[1]}"` },
  { re: /^已创建歌单「(.+)」$/, to: (m) => `Created playlist "${m[1]}"` },
  {
    re: /^已新建歌单「(.+)」并添加 (\d+) 首$/,
    to: (m) => `Created playlist "${m[1]}" and added ${m[2]} songs`,
  },
  { re: /^已新建歌单「(.+)」并添加歌曲$/, to: (m) => `Created playlist "${m[1]}" and added songs` },
  { re: /^已导入歌单「(.+)」$/, to: (m) => `Imported playlist "${m[1]}"` },
  { re: /^共 (\d+) 条，(\d+) 首已导入$/, to: (m) => `${m[1]} entries, ${m[2]} songs imported` },
  { re: /^歌曲属性：(.+)$/, to: (m) => `Song properties: ${m[1]}` },
  { re: /^歌单名称$/, to: 'Playlist name' },
  { re: /^主题：平面 · (.+)$/, to: (m) => `Theme: Flat · ${translateToken(m[1])}` },
  { re: /^主题：渐变 · (.+)$/, to: (m) => `Theme: Gradient · ${translateToken(m[1])}` },
  { re: /^主题：模糊 · (.+)$/, to: (m) => `Theme: Blur · ${translateToken(m[1])}` },
  { re: /^界面缩放 (.+)$/, to: (m) => `Interface scale ${translateToken(m[1])}` },
  { re: /^返回(.+)列表 \(Esc\)$/, to: (m) => `Back to ${translateToken(m[1])} list (Esc)` },
  { re: /^返回(.+)列表$/, to: (m) => `Back to ${translateToken(m[1])} list` },
  { re: /^定位到正在播放的(.+)$/, to: (m) => `Locate current ${translateToken(m[1])}` },
  { re: /^切换到 (.+) 歌词界面$/, to: (m) => `Switch to ${translateToken(m[1])} lyrics` },
  { re: /^切换歌词样式 (\d)$/, to: (m) => `Switch to lyric style ${m[1]}` },
  { re: /^删除最近搜索 (.+)$/, to: (m) => `Remove recent search ${m[1]}` },
  { re: /^没有找到匹配的(.+)$/, to: (m) => `No matching ${translateToken(m[1])}` },
  { re: /^(.+) - 无歌词$/, to: (m) => `${m[1]} - no lyrics` },
  { re: /^发现新版本 v(.+)$/, to: (m) => `New version v${m[1]} available` },
  {
    re: /^扫描完成，但 (\d+) 首歌曲未能写入曲库$/,
    to: (m) => `Scan complete, but ${m[1]} songs could not be saved`,
  },
  {
    re: /^扫描完成，(\d+) 首歌曲元数据读取失败$/,
    to: (m) => `Scan complete, ${m[1]} songs had metadata errors`,
  },
  { re: /^扫描失败：(.+)$/, to: (m) => `Scan failed: ${m[1]}` },
  { re: /^部分失败 (\d+)\/(\d+)$/, to: (m) => `Partially failed: ${m[1]}/${m[2]}` },
  { re: /^已添加喜欢 (\d+) 首$/, to: (m) => `Added ${m[1]} songs to Liked` },
  { re: /^已取消喜欢 (\d+) 首$/, to: (m) => `Removed ${m[1]} songs from Liked` },
  { re: /^已清空 (\d+) 条日志$/, to: (m) => `Cleared ${m[1]} log entries` },
  {
    re: /^发现 (\d+) 首缺失歌曲，可选择新位置重新定位$/,
    to: (m) => `Found ${m[1]} missing songs. Choose a new location to relocate them.`,
  },
  { re: /^已重新定位 (\d+) 首歌曲$/, to: (m) => `Relocated ${m[1]} songs` },
  {
    re: /^已将 (\d+) 首添加到歌单「(.+)」$/,
    to: (m) => `Added ${m[1]} songs to playlist "${m[2]}"`,
  },
  {
    re: /^已添加 (\d+) 首到「我喜欢」，(\d+) 首已喜欢$/,
    to: (m) => `Added ${m[1]} songs to Liked; ${m[2]} already liked`,
  },
  { re: /^已将 (\d+) 首添加到「我喜欢」$/, to: (m) => `Added ${m[1]} songs to Liked` },
  {
    re: /^已新建歌单「(.+)」并添加 (\d+) 首$/,
    to: (m) => `Created playlist "${m[1]}" and added ${m[2]} songs`,
  },
  {
    re: /^已新建歌单「(.+)」并添加歌曲$/,
    to: (m) => `Created playlist "${m[1]}" and added the song`,
  },
  {
    re: /^单击列表里的歌曲即可播放；.*/,
    to: 'Click a song in any list to play; Space toggles playback, Cmd/Ctrl + ←/→ changes tracks, ←/→ seeks 5s, ↑/↓ adjusts volume. Search supports Chinese, English, and pinyin.',
  },
  {
    re: /^主题：(.+) · (.+)$/,
    to: (m) => `Theme: ${translateToken(m[1])} · ${translateToken(m[2])}`,
  },
  { re: /^副文件夹 (\d+)$/, to: (m) => `Secondary folder ${m[1]}` },
  { re: /^删除副文件夹 (.+)$/, to: (m) => `Remove secondary folder ${m[1]}` },
  { re: /^发现 (\d+) 首$/, to: (m) => `Found ${m[1]} songs` },
  { re: /^跳过 (\d+) 首未变$/, to: (m) => `Skipped ${m[1]} unchanged` },
  { re: /^(\d+) 首写库失败$/, to: (m) => `${m[1]} failed to save` },
  { re: /^(\d+) 首元数据异常$/, to: (m) => `${m[1]} metadata errors` },
  {
    re: /^\n?未选择新位置的副文件夹（(.+)）里的歌曲将无法匹配。$/,
    to: (m) => `Songs in unmatched secondary folders (${m[1]}) will not be matched.`,
  },
  { re: /^， (\d+) 首未匹配$/, to: (m) => `, ${m[1]} unmatched` },
  {
    re: /^已恢复曲库数据：匹配 (\d+)\/(\d+) 首$/,
    to: (m) => `Library restored: ${m[1]}/${m[2]} songs matched`,
  },
  {
    re: /^已恢复曲库数据：匹配 (\d+)\/(\d+) 首， (\d+) 首未匹配$/,
    to: (m) => `Library restored: ${m[1]}/${m[2]} songs matched, ${m[3]} unmatched`,
  },
  {
    re: /^歌单 (\d+) 个 · 喜欢 (\d+) 首 · 历史 (\d+) 条$/,
    to: (m) => `Playlists ${m[1]} · Liked ${m[2]} · History ${m[3]}`,
  },
  { re: /^(\d+) 首未匹配（(.+)）$/, to: (m) => `${m[1]} unmatched (${m[2]})` },
  {
    re: /^发现 (\d+) 首缺失歌曲，可选择新位置重新定位$/,
    to: (m) => `Found ${m[1]} missing songs. Choose a new location to relocate them.`,
  },
  {
    re: /^发现 (\d+) 首缺失歌曲（如「(.+)」），可选择新位置重新匹配$/,
    to: (m) => `Found ${m[1]} missing songs (e.g. "${m[2]}"). Choose a new location to match them.`,
  },
  {
    re: /^已恢复曲库数据：匹配 (\d+)\/(\d+) 首， (\d+) 首未匹配$/,
    to: (m) => `Library restored: ${m[1]}/${m[2]} songs matched, ${m[3]} unmatched`,
  },
  {
    re: /^升级前自动备份已开启 · 自动保留最近 (\d+) 份 · 手动备份不参与轮转$/,
    to: (m) => `Pre-upgrade auto backup on · keeps latest ${m[1]} · manual backups excluded`,
  },
  { re: /^已是最新版本 v(.+)$/, to: (m) => `Up to date: v${m[1]}` },
  { re: /^当前版本 v(.+)$/, to: (m) => `Current version v${m[1]}` },
  { re: /^检查更新失败：(.+)$/, to: (m) => `Update check failed: ${m[1]}` },
  { re: /^\(当前 v(.+)\)$/, to: (m) => `(current v${m[1]})` },
  { re: /^恢复备份 v(.+)$/, to: (m) => `Restore backup v${m[1]}` },
  { re: /^副文件夹「(.+)」$/, to: (m) => `Secondary folder "${m[1]}"` },
  {
    re: /^(\d+) 首歌曲 · 歌单 (\d+) 个 · 喜欢 (\d+) 首$/,
    to: (m) => `${m[1]} songs · ${m[2]} playlists · ${m[3]} liked`,
  },
  {
    re: /^(\d+) 首歌曲 · 歌单 (\d+) 个 · 喜欢 (\d+) 首 · 导出于 (.+)$/,
    to: (m) => `${m[1]} songs · ${m[2]} playlists · ${m[3]} liked · exported ${m[4]}`,
  },
  { re: /^· 导出于 (.+)$/, to: (m) => `· Exported ${m[1]}` },
  {
    re: /^完整的键盘快捷键：按 (.+) \/ 打开快捷键帮助。$/,
    to: (m) => `All keyboard shortcuts: press ${m[1]} / to open shortcut help.`,
  },
  {
    re: /^日志文件：(.+)（重启\/崩溃后仍保留，最多轮转一份 5MB 备份）$/,
    to: (m) => `Log file: ${m[1]} (kept after restart/crash, one 5MB rotated backup)`,
  },
  { re: /^已清空 (\d+) 首隐藏歌曲$/, to: (m) => `Cleared ${m[1]} hidden songs` },
  { re: /^已播放 (\d+) 次$/, to: (m) => `Played ${m[1]} times` },
  { re: /^在(.+)内搜索歌曲$/, to: (m) => `Search songs in ${m[1]}` },
  { re: /^重命名歌单 (.+)$/, to: (m) => `Rename playlist ${m[1]}` },
  { re: /^删除歌单 (.+)$/, to: (m) => `Delete playlist ${m[1]}` },
  { re: /^导出歌单 (.+) 为 M3U$/, to: (m) => `Export playlist ${m[1]} as M3U` },
  { re: /^\[错误: (.+)\]$/, to: (m) => `[Error: ${m[1]}]` },
  { re: /^(.+)（调试中）$/, to: (m) => `${translateToken(m[1])} (Beta)` },
  { re: /^(.+)（Beta）$/, to: (m) => `${translateToken(m[1])} (Beta)` },
  { re: /^(.+)（Pre-Alpha）$/, to: (m) => `${translateToken(m[1])} (Pre-Alpha)` },
  { re: /^发现 (\d+) 首缺失歌曲$/, to: (m) => `${m[1]} missing songs found` },
  {
    re: /^(最小|很小|紧凑|稍小|标准|稍大|放大|很大|最大) · (.+)$/,
    to: (m) => `${translateToken(m[1])} · ${translateUiText(m[2])}`,
  },
  { re: /^选择歌单 · 已选 (\d+) 首$/, to: (m) => `Select playlist · ${m[1]} selected` },
  { re: /^添加歌曲到「(.+)」$/, to: (m) => `Add songs to "${m[1]}"` },
  { re: /^新建歌单并把这 (\d+) 首加进去$/, to: (m) => `Create a playlist and add ${m[1]} songs` },
  {
    re: /^这些歌曲已在歌单「(.+)」中$/,
    to: (m) => `These songs are already in playlist "${m[1]}"`,
  },
  {
    re: /^已添加 (\d+) 首到歌单「(.+)」，(\d+) 首已在歌单中$/,
    to: (m) => `Added ${m[1]} songs to playlist "${m[2]}"; ${m[3]} already there`,
  },
  { re: /^已添加到歌单「(.+)」$/, to: (m) => `Added to playlist "${m[1]}"` },
  { re: /^已添加到「我喜欢」$/, to: 'Added to Liked' },
  { re: /^这些歌曲已在「我喜欢」中$/, to: 'These songs are already in Liked' },
  { re: /^添加歌曲到「(.+)」$/, to: (m) => `Add songs to "${m[1]}"` },
  { re: /^已移除 (.+) 首$/, to: (m) => `Removed ${m[1]} songs` },
  { re: /^将 \d+ 首加入歌单「(.+)」$/, to: (m) => `Add to playlist "${m[1]}"` },
  { re: /^歌曲数$/, to: 'Songs' },
  { re: /^(.+) · (\d+) 首$/, to: (m) => `${m[1]} · ${m[2]} songs` },
  { re: /^(\d+) 首 · (\d+) 张专辑$/, to: (m) => `${m[1]} songs · ${m[2]} albums` },
  {
    re: /^([A-Za-z0-9 ]+) \/ 共 (\d+) (.+)$/,
    to: (m) => `${m[1]} / ${m[2]} ${translateToken(m[3])}`,
  },
  { re: /^已退出?多选模式$/, to: 'Multi-select off' },
  { re: /^首$/, to: 'songs' },
  { re: /^张$/, to: 'albums' },
  { re: /^位$/, to: 'artists' },
  { re: /^个$/, to: '' },
  { re: /^条$/, to: 'entries' },
  { re: /^共$/, to: 'Total' },
  { re: /^已选择$/, to: 'Selected' },
  { re: /^正在播放$/, to: 'Now playing' },
]

const TOKEN_EN: Record<string, string> = {
  专辑: 'Albums',
  歌手: 'Artists',
  歌单: 'Playlists',
  本地: 'Local',
  喜欢: 'Liked',
  我喜欢: 'Liked',
  历史: 'History',
  播放历史: 'History',
  隐藏: 'Hidden',
  已隐藏: 'Hidden',
  平面: 'Flat',
  渐变: 'Gradient',
  模糊: 'Blur',
  '平面 1': 'Flat 1',
  '平面 2': 'Flat 2',
  '渐变 1': 'Gradient 1',
  '渐变 2': 'Gradient 2',
  '模糊 1': 'Blur 1',
  '模糊 2': 'Blur 2',
  所有: 'all',
  专辑列表: 'albums',
  歌手列表: 'artists',
  歌单列表: 'playlists',
  原版: 'Classic',
  'Windows 适配版': 'Windows Flat',
  平面特效版: 'Flat FX',
  狂野平面版: 'Wild Flat',
}

function translateToken(token: string): string {
  return EN_TEXT[token] ?? TOKEN_EN[token] ?? token
}

/** Translate one UI string (preserving leading/trailing whitespace). */
export function translateUiText(raw: string): string {
  if (!raw || !/[\u4e00-\u9fff]/.test(raw)) return raw
  const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/)
  if (!match) return raw
  const [, lead, inner, trail] = match
  if (!inner) return raw
  let out = EN_TEXT[inner]
  if (!out) {
    for (const p of EN_PATTERNS) {
      const m = inner.match(p.re)
      if (m) {
        out = typeof p.to === 'function' ? p.to(m) : inner.replace(p.re, p.to)
        break
      }
    }
  }
  if (!out) return raw
  return `${lead}${out}${trail}`
}

export function hasEnglishTranslation(raw: string): boolean {
  return translateUiText(raw) !== raw
}
