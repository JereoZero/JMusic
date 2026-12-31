// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'
import {
  STATIC_CONTRACT_ALLOWLIST,
  validateStaticContractAllowlist,
} from '../../test/staticContractAllowlist'

const TEST_FILE = 'src/styles/__tests__/interactionMotionContracts.test.ts'
const CONTRACT_SOURCES = new Set(
  STATIC_CONTRACT_ALLOWLIST.find((entry) => entry.testFile === TEST_FILE)?.sources ?? []
)

const sourceCache = new Map<string, Promise<string>>()

function read(relativePath: string): Promise<string> {
  if (!CONTRACT_SOURCES.has(relativePath)) {
    throw new Error(`静态契约读取了未登记的生产文件: ${relativePath}`)
  }
  let pending = sourceCache.get(relativePath)
  if (!pending) {
    pending = readSource(relativePath)
    sourceCache.set(relativePath, pending)
  }
  return pending
}

function countOccurrences(source: string, needle: string): number {
  return source.split(needle).length - 1
}

/**
 * 原 hoverFeedbackMotion 最后一项会遍历全仓 100+ 个 ts/tsx。
 * 第二阶段收敛为显式清单：只覆盖当初 active:scale 收口涉及的生产文件，
 * 不再扫描其他领域新增文件导致连带失败。
 */
const LEGACY_SCALE_SWEEP_FILES = [
  'src/components/albums/AlbumsGridParts.tsx',
  'src/components/albums/EntityDetail.tsx',
  'src/components/AlertDialog.tsx',
  'src/components/artist/ArtistCoverPicker.tsx',
  'src/components/ArtistCoverDialog.tsx',
  'src/components/ErrorBoundary.tsx',
  'src/components/GlobalCommandPalette.tsx',
  'src/components/miniPopup/MiniPopupPlaylistPanel.tsx',
  'src/components/player/CoverPlayButton.tsx',
  'src/components/player/LyricsFontMenu.tsx',
  'src/components/player/LyricsNormalLayout.tsx',
  'src/components/player/LyricsPane.tsx',
  'src/components/player/MiniQueuePanel.tsx',
  'src/components/player/QueueClearButton.tsx',
  'src/components/player/QueueFilterBar.tsx',
  'src/components/player/QueueItem.tsx',
  'src/components/player/QueueMoreMenu.tsx',
  'src/components/player/QueueNoMatchState.tsx',
  'src/components/player/QueuePanel.tsx',
  'src/components/playlist/AddSongsToPlaylistPanel.tsx',
  'src/components/playlist/AddToPlaylistPanel.tsx',
  'src/components/playlist/PlaylistCards.tsx',
  'src/components/playlist/PlaylistCoverPicker.tsx',
  'src/components/playlist/PlaylistDetail.tsx',
  'src/components/PlaylistDialogs.tsx',
  'src/components/PlaylistPickerPopover.tsx',
  'src/components/settings/BackgroundSettingsCard.tsx',
  'src/components/settings/SettingsAboutSection.tsx',
  'src/components/settings/SettingsAgentTab.tsx',
  'src/components/settings/settingsCardStyles.ts',
  'src/components/settings/SettingsDebugTab.tsx',
  'src/components/settings/SettingsFolderSection.tsx',
  'src/components/settings/SettingsGeneralTab.tsx',
  'src/components/settings/SettingsMaintenanceCard.tsx',
  'src/components/settings/StandardHiddenFeatureSwitches.tsx',
  'src/components/settings/TabButton.tsx',
  'src/components/settings/ThemeColorSection.tsx',
  'src/components/settings/ToggleSwitch.tsx',
  'src/components/settings/UiScaleSection.tsx',
  'src/components/ShortcutsHelp.tsx',
  'src/components/songList/songListShared.ts',
  'src/components/SongPropertiesDialog.tsx',
  'src/components/ViewHeader.tsx',
  'src/components/windowControls/WindowsWindowControls.tsx',
  'src/views/albums/AlbumsGridPane.tsx',
  'src/views/LyricsView.tsx',
  'src/views/PlaylistsView.tsx',
] as const

describe('2号动效交互集中契约（node）', () => {
  beforeAll(() => {
    expect(validateStaticContractAllowlist(STATIC_CONTRACT_ALLOWLIST)).toEqual([])
  })

  describe('悬停 / Dock 缩放反馈', () => {
    it('普通 m3-state 按钮统一按底栏上一首 / 下一首的节奏缩放状态层，并排除整行控件与自定义控件', async () => {
      const css = await read('src/styles/base/m3.css')
      const start = css.indexOf('.m3-state::before {')
      const end = css.indexOf('.m3-state:disabled {', start)
      expect(start).toBeGreaterThanOrEqual(0)
      expect(end).toBeGreaterThan(start)
      const block = css.slice(start, end)

      expect(block).toContain('transform: scale(var(--state-bg-scale, 1));')
      expect(block).toContain(
        'transform var(--state-bg-duration, 240ms) var(--state-bg-ease, var(--md-ease-emphasized));'
      )
      expect(block).toContain('transform: scale(var(--state-bg-hover-scale, 1));')
      expect(block).toContain('transform: scale(var(--state-bg-press-scale, 1));')

      const varsStart = css.indexOf('button.m3-state {')
      expect(varsStart).toBeGreaterThanOrEqual(0)
      const vars = css.slice(varsStart, css.indexOf('}', css.indexOf('button.m3-state:is(')) + 1)
      expect(vars).toContain('--state-bg-scale: 0.9;')
      expect(vars).toContain('--state-bg-hover-scale: 1.16;')
      expect(vars).toContain('--state-bg-press-scale: 1.06;')
      expect(vars).toContain('.hover-pill')
      expect(vars).toContain('.play-all-pill')
      expect(vars).toContain('.sidebar-nav-item')
      expect(vars).toContain('.group\\/logo')
      expect(vars).toContain('.group\\/btn')
      expect(vars).toContain('.dock-hover-scale')
      expect(vars).toContain("[class~='w-full']")
    })

    it('设置页按钮、开关与主题选项统一整块 1.05 / 0.95 缩放，避免状态层叠加双倍放大', async () => {
      const themeCard = await read('src/components/settings/BackgroundSettingsCard.tsx')
      expect(themeCard).toContain('m3-state gravity-press-soft dock-hover-scale')
      expect(themeCard).not.toContain('hover:-translate-y-0.5')
      expect(themeCard).not.toContain('transition-[border-color,transform]')
      expect(themeCard).toContain(
        'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
      )

      const sharedMotion = 'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
      const files = [
        'src/components/settings/TabButton.tsx',
        'src/components/settings/ToggleSwitch.tsx',
        'src/components/settings/SettingsGeneralTab.tsx',
        'src/components/settings/SettingsMaintenanceCard.tsx',
        'src/components/settings/SettingsDebugTab.tsx',
        'src/components/settings/SettingsAgentTab.tsx',
        'src/components/settings/SettingsFolderSection.tsx',
        'src/components/settings/StandardHiddenFeatureSwitches.tsx',
        'src/components/settings/ThemeColorSection.tsx',
        'src/components/settings/UiScaleSection.tsx',
        'src/components/settings/settingsContentClasses.ts',
      ]
      for (const file of files) {
        const source = await read(file)
        expect(source, `${file} 缺少设置页统一悬停缩放`).toContain(sharedMotion)
      }
      // 关于与帮助页的按钮已统一收口到共享按钮样式类
      const aboutSource = await read('src/components/settings/SettingsAboutSection.tsx')
      expect(aboutSource).toContain("from './settingsContentClasses'")
      const buttonStyles = await read('src/components/settings/settingsCardStyles.ts')
      expect(buttonStyles.match(/dock-hover-scale \[--dock-hover-scale:1\.05\]/g)?.length).toBe(3)
      expect(buttonStyles).not.toContain('active:scale-[0.98]')
      expect(aboutSource).not.toContain('active:scale-[0.98]')
      const agent = await read('src/components/settings/SettingsAgentTab.tsx')
      expect(agent).not.toContain('active:scale-[0.98]')
    })

    it('带常驻底色 / 外边框的胶囊按钮由独立背景层按播放全部节奏缩放，文字与图标保持固定', async () => {
      const utilities = await read('src/styles/base/utilities.css')
      const start = utilities.indexOf('.hover-pill {')
      const end = utilities.indexOf('.pb-btn {', start)
      expect(start).toBeGreaterThanOrEqual(0)
      expect(end).toBeGreaterThan(start)
      const block = utilities.slice(start, end)

      expect(block).toContain('--hover-pill-scale: 1.045;')
      expect(block).toContain('--hover-pill-press-scale: 0.96;')
      expect(block).toContain(
        'transform var(--hover-pill-duration, 280ms) var(--hover-pill-ease, var(--md-ease-gravity-snap)),'
      )
      expect(block).toContain('.hover-pill.m3-state::before')
      expect(block).toContain('content: none;')
      expect(block).toContain('transform: scale(var(--hover-pill-scale));')
      expect(block).toContain('transform: scale(var(--hover-pill-press-scale));')
      expect(block).toContain('.now-playing-button-bg')
      expect(block).toContain('border: 1px solid var(--hairline);')
      expect(block).toContain('border-color: rgba(255, 255, 255, 0.2);')

      const prefersReduced = utilities.slice(
        utilities.indexOf('@media (prefers-reduced-motion: reduce)')
      )
      expect(prefersReduced).toContain('button.m3-state {')
      expect(prefersReduced).toContain('--state-bg-hover-scale: 1;')
      expect(prefersReduced).toContain('.hover-pill:hover .hover-pill-bg')
      const lowPerf = utilities.slice(utilities.indexOf('html.low-performance button.m3-state'))
      expect(lowPerf).toContain('--state-bg-hover-scale: 1;')
      expect(lowPerf).toContain('.m3-state::before')
      expect(lowPerf).toContain('.hover-pill:hover .hover-pill-bg')

      const nowPlaying = await read('src/components/NowPlayingButton.tsx')
      expect(nowPlaying).toContain('now-playing-button hover-pill m3-state')
      expect(nowPlaying).toContain('relative z-10 whitespace-nowrap')
      expect(nowPlaying).toContain('hover-pill-bg now-playing-button-bg')
      const surfaceStart = nowPlaying.indexOf('hover-pill-bg now-playing-button-bg')
      expect(nowPlaying.slice(surfaceStart)).toContain(
        'style={useFlatSurface ? { backgroundColor: playerBarSurface } : undefined}'
      )

      const playlist = await read('src/components/playlist/PlaylistDetail.tsx')
      expect(playlist).toContain('hover-pill m3-state inline-flex items-center gap-2 h-11')
      expect(playlist).toContain(
        '<span aria-hidden="true" className="hover-pill-bg bg-white/[0.06]" />'
      )
      expect(playlist).toContain('<ListPlus size={16} className="relative z-10" />')
      expect(playlist).toContain('<span className="relative z-10">添加歌曲</span>')
    })

    it('歌词页与歌词菜单按钮统一走 Dock 整颗缩放，不残留 framer-motion 或旧 active:scale', async () => {
      const normal = await read('src/components/player/LyricsNormalLayout.tsx')
      expect(normal).not.toContain("from 'framer-motion'")
      expect(normal).toContain(
        'm3-state dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.94]'
      )

      const view = await read('src/views/LyricsView.tsx')
      expect(view).not.toContain("from 'framer-motion'")
      expect(view).not.toContain('active:scale-90')
      expect(view).not.toContain('active:scale-95')
      expect(view).toContain(
        'bg-white/10 text-sm dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97]'
      )
      expect(view).toContain(
        'justify-center dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
      )
      expect(view).toContain('lyrics-immersive-exit')
      expect(view).toContain(
        'lyrics-apple-exit dock-hover-scale [--dock-hover-scale:1.08] [--dock-press-scale:0.9]'
      )
      expect(view).toContain('dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96]')

      const menu = await read('src/components/player/LyricsFontMenu.tsx')
      expect(
        menu.match(
          /m3-state gravity-press-soft dock-hover-scale \[--dock-hover-scale:1\.02\] \[--dock-press-scale:0\.98\]/g
        )?.length
      ).toBe(2)
    })

    it('封面选择器选项行悬停时只把封面缩略图放大到 1.06', async () => {
      for (const file of [
        'src/components/playlist/PlaylistCoverPicker.tsx',
        'src/components/artist/ArtistCoverPicker.tsx',
      ]) {
        const source = await read(file)
        expect(source, `${file} 选项行缺少 group`).toContain(
          'm3-state group w-full flex items-center gap-3'
        )
        expect(source, `${file} 封面缩略图缺少 1.06 分组悬停缩放`).toContain(
          'dock-hover-group-scale [--dock-hover-scale:1.06]'
        )
      }
    })

    it('清空队列筛选与各处清空搜索 X 按钮统一 Dock 1.1 / 0.94 缩放反馈', async () => {
      const motion = 'dock-hover-scale [--dock-hover-scale:1.1] [--dock-press-scale:0.94]'
      for (const file of [
        'src/components/player/QueueFilterBar.tsx',
        'src/components/ViewHeader.tsx',
        'src/components/playlist/PlaylistDetail.tsx',
        'src/components/albums/EntityDetail.tsx',
        'src/components/GlobalCommandPalette.tsx',
      ]) {
        const source = await read(file)
        expect(source, `${file} 清空按钮缺少 Dock 缩放`).toContain(motion)
      }
    })

    it('统计胶囊、分段筛选与清除歌手筛选 X 统一 Dock / gravity 反馈', async () => {
      const entity = await read('src/components/albums/EntityDetail.tsx')
      expect(entity).not.toContain('active:scale-95')
      expect(entity).not.toContain('transition-[background-color,border-color,color,transform]')
      expect(entity).toContain(
        'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
      )

      const gridParts = await read('src/components/albums/AlbumsGridParts.tsx')
      expect(gridParts).toContain(
        'm3-state gravity-press-soft px-3 h-8 rounded-full text-[12px] font-medium whitespace-nowrap'
      )

      const pane = await read('src/views/albums/AlbumsGridPane.tsx')
      expect(pane).toContain(
        'm3-state dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.94]'
      )
    })

    it('歌单新建占位卡整卡 Dock 1.03 / 0.98，内层加号悬停 1.04', async () => {
      const cards = await read('src/components/playlist/PlaylistCards.tsx')
      expect(cards).toContain(
        'dock-hover-scale [--dock-hover-scale:1.03] [--dock-press-scale:0.98]'
      )
      expect(cards).toContain('dock-hover-group-scale [--dock-hover-scale:1.04]')
      expect(cards).not.toContain('active:scale-[0.98]')
      expect(cards).not.toContain('--dock-hover-scale:1.08')
    })

    it('Dock 默认倍率使用零优先级 :where，组件自定义倍率可以覆盖默认值', async () => {
      const css = await read('src/styles/base/utilities.css')
      const whereStart = css.indexOf(':where(.dock-hover-scale, .dock-hover-group-scale)')
      expect(whereStart).toBeGreaterThanOrEqual(0)
      const whereBlock = css.slice(whereStart, css.indexOf('}', whereStart) + 1)
      expect(whereBlock).toContain('--dock-hover-scale: 1.04;')
      expect(whereBlock).toContain('--dock-press-scale: 0.97;')

      const mainStart = css.indexOf('.dock-hover-scale,\n.dock-hover-group-scale {')
      expect(mainStart).toBeGreaterThanOrEqual(0)
      const mainBlock = css.slice(mainStart, css.indexOf('}', mainStart) + 1)
      expect(mainBlock).not.toContain('--dock-hover-scale:')
      expect(mainBlock).not.toContain('--dock-press-scale:')
    })

    it('对话框/弹层非行按钮统一 Dock 口径，清理旧 active:scale-[0.98] 且不误改整行控件', async () => {
      const dialogFiles = [
        'src/components/AlertDialog.tsx',
        'src/components/ArtistCoverDialog.tsx',
        'src/components/GlobalCommandPalette.tsx',
        'src/components/PlaylistDialogs.tsx',
        'src/components/PlaylistPickerPopover.tsx',
        'src/components/ShortcutsHelp.tsx',
        'src/components/SongPropertiesDialog.tsx',
        'src/components/artist/ArtistCoverPicker.tsx',
        'src/components/miniPopup/MiniPopupPlaylistPanel.tsx',
        'src/components/player/LyricsFontMenu.tsx',
        'src/components/player/QueueClearButton.tsx',
        'src/components/player/QueueItem.tsx',
        'src/components/player/QueueMoreMenu.tsx',
        'src/components/player/QueueNoMatchState.tsx',
        'src/components/player/QueuePanel.tsx',
        'src/components/playlist/AddSongsToPlaylistPanel.tsx',
        'src/components/playlist/AddToPlaylistPanel.tsx',
        'src/components/playlist/PlaylistCoverPicker.tsx',
        'src/views/PlaylistsView.tsx',
      ]
      for (const file of dialogFiles) {
        const source = await read(file)
        expect(source, `${file} 仍残留旧 active:scale-[0.98]`).not.toContain('active:scale-[0.98]')
      }

      const gravityFiles = [
        'src/components/SongPropertiesDialog.tsx',
        'src/components/player/LyricsFontMenu.tsx',
        'src/components/player/QueueClearButton.tsx',
        'src/components/player/QueueItem.tsx',
        'src/components/player/QueueMoreMenu.tsx',
        'src/components/player/QueuePanel.tsx',
      ]
      for (const file of gravityFiles) {
        const source = await read(file)
        for (const line of source.split(/\r?\n/)) {
          if (line.includes('gravity-press')) {
            expect(line, `${file} 存在未接入 Dock 的 gravity-press 控件: ${line.trim()}`).toContain(
              'dock-hover-scale'
            )
          }
        }
      }

      const closeMotion = 'dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]'
      for (const file of [
        'src/components/ArtistCoverDialog.tsx',
        'src/components/PlaylistDialogs.tsx',
        'src/components/PlaylistPickerPopover.tsx',
        'src/components/ShortcutsHelp.tsx',
        'src/components/miniPopup/MiniPopupPlaylistPanel.tsx',
        'src/components/SongPropertiesDialog.tsx',
        'src/components/player/QueueClearButton.tsx',
        'src/components/player/QueueMoreMenu.tsx',
        'src/components/player/QueuePanel.tsx',
      ]) {
        const source = await read(file)
        expect(source, `${file} 缺少关闭/图标按钮 Dock 1.05/0.95`).toContain(closeMotion)
      }

      const actionMotion =
        'm3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97]'
      const compactMotion =
        'm3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96]'
      const alert = await read('src/components/AlertDialog.tsx')
      expect(countOccurrences(alert, actionMotion)).toBe(2)
      const dialogs = await read('src/components/PlaylistDialogs.tsx')
      expect(countOccurrences(dialogs, actionMotion)).toBe(2)
      expect(countOccurrences(dialogs, closeMotion)).toBe(1)
      const miniPopup = await read('src/components/miniPopup/MiniPopupPlaylistPanel.tsx')
      expect(countOccurrences(miniPopup, actionMotion)).toBe(2)
      expect(countOccurrences(miniPopup, compactMotion)).toBe(2)
      const addSongs = await read('src/components/playlist/AddSongsToPlaylistPanel.tsx')
      expect(addSongs).toContain(compactMotion)
      expect(countOccurrences(addSongs, actionMotion)).toBe(2)
      const addTo = await read('src/components/playlist/AddToPlaylistPanel.tsx')
      expect(countOccurrences(addTo, actionMotion)).toBe(2)
      expect(countOccurrences(addTo, compactMotion)).toBe(3)
      expect(addTo).toContain(
        "const ROW_CLASS = 'm3-state w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left'"
      )
      const playlists = await read('src/views/PlaylistsView.tsx')
      expect(playlists).toContain(
        'm3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] inline-flex items-center gap-1.5 h-10 px-4'
      )
      for (const file of [
        'src/components/artist/ArtistCoverPicker.tsx',
        'src/components/playlist/PlaylistCoverPicker.tsx',
      ]) {
        const source = await read(file)
        expect(countOccurrences(source, compactMotion)).toBe(2)
      }
      const palette = await read('src/components/GlobalCommandPalette.tsx')
      expect(palette).toContain(compactMotion)
      expect(palette).toContain(
        'dock-hover-scale [--dock-hover-scale:1.1] [--dock-press-scale:0.94]'
      )
      expect(palette).toContain(
        "'w-full flex items-center gap-3 px-3 h-11 rounded-[12px] text-left transition-colors'"
      )
      const props = await read('src/components/SongPropertiesDialog.tsx')
      expect(
        countOccurrences(
          props,
          'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96]'
        )
      ).toBe(3)
      const fontMenu = await read('src/components/player/LyricsFontMenu.tsx')
      expect(
        countOccurrences(
          fontMenu,
          'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98]'
        )
      ).toBe(2)
      expect(
        countOccurrences(fontMenu, '[--dock-hover-scale:1.05] [--dock-press-scale:0.95]')
      ).toBe(4)
      expect(
        countOccurrences(fontMenu, '[--dock-hover-scale:1.04] [--dock-press-scale:0.96]')
      ).toBe(2)
      const queueItem = await read('src/components/player/QueueItem.tsx')
      expect(countOccurrences(queueItem, closeMotion)).toBe(2)
      expect(await read('src/components/player/QueueNoMatchState.tsx')).toContain(compactMotion)
    })

    it('旧 active:scale 收口清单不再残留旧按压缩放，封面与歌词浮动按钮统一接入 Dock', async () => {
      const offenders: string[] = []
      for (const file of LEGACY_SCALE_SWEEP_FILES) {
        const source = await read(file)
        if (/(?:group-)?active:scale-/.test(source)) offenders.push(file)
      }
      expect(offenders, `以下文件仍残留旧按压 CSS 缩放：${offenders.join(', ')}`).toEqual([])

      for (const file of [
        'src/components/player/CoverPlayButton.tsx',
        'src/components/player/MiniQueuePanel.tsx',
        'src/components/player/LyricsPane.tsx',
      ]) {
        const source = await read(file)
        expect(source, `${file} 未接入 Dock 反馈`).toContain('dock-hover-scale')
      }

      const lyricsPane = await read('src/components/player/LyricsPane.tsx')
      expect(lyricsPane).not.toContain('whileHover')
      expect(lyricsPane).not.toContain('whileTap')
    })

    it('正在播放背景层接管主题表面、毛玻璃与低性能规则', async () => {
      const backgroundTheme = await read('src/styles/background-theme.css')
      expect(backgroundTheme).toContain('.now-playing-button-bg {')
      expect(backgroundTheme).toContain('.main-bg-theme-shell .now-playing-button-bg {')
      expect(backgroundTheme).toContain('.main-bg-glass-shell .now-playing-button-bg {')
      expect(backgroundTheme).toContain(
        '.main-bg-glass-shell[data-main-background-kind] .now-playing-button-bg {'
      )
      expect(backgroundTheme).not.toMatch(/\.now-playing-button\s*\{/)

      const performance = await read('src/styles/performance.css')
      expect(performance).toContain('html.low-performance .now-playing-button-bg,')
    })
  })

  describe('点击 / 松手反馈', () => {
    it('按压缩短到 90ms，松开 280ms 带回弹；悬停离开仍保留 560ms 慢回落', async () => {
      const tokens = await read('src/styles/base/tokens.css')
      const utilities = await read('src/styles/base/utilities.css')
      expect(tokens).toContain('--md-dur-press: 90ms;')
      expect(tokens).toContain('--md-dur-press-release: 280ms;')
      expect(utilities).toContain('--dock-leave-duration: 560ms;')
      expect(utilities).toContain('transition-duration: var(--md-dur-press);')
      expect(utilities).toContain('.dock-hover-scale[data-press-release]:not(:disabled):hover')
      expect(utilities).toContain('transition-duration: var(--md-dur-press-release);')
      expect(utilities).toContain('transition-timing-function: var(--md-ease-gravity-snap);')
    })

    it('m3 状态层与 gravity-press 按钮按下 / 松开分别使用快压实和回弹曲线', async () => {
      const css = await read('src/styles/base/m3.css')
      expect(css).toContain('--state-bg-duration: var(--md-dur-press);')
      expect(css).toContain('.m3-state[data-press-release]::before')
      expect(css).toContain('--state-bg-duration: var(--md-dur-press-release);')
      expect(css).toContain('.gravity-press:active:not(:disabled),')
      expect(css).toContain('.gravity-press[data-press-release]:not(:disabled),')
      expect(css).toContain('--press-transform-duration: var(--md-dur-press);')
      expect(css).toContain('--press-transform-duration: var(--md-dur-press-release);')
      expect(css).toContain('var(--press-transform-ease, var(--md-ease-gravity-snap));')
    })

    it('专辑 / 歌手 / 歌单卡片由外层整体承压，规避封面近邻 hover 的内联 scale 覆盖', async () => {
      const utilities = await read('src/styles/base/utilities.css')
      const albumCard = await read('src/components/albums/AlbumCoverCard.tsx')
      const playlistCards = await read('src/components/playlist/PlaylistCards.tsx')
      expect(utilities).toContain('.card-press-scale {')
      expect(utilities).toContain('.group:active .card-press-scale {')
      expect(utilities).toContain('scale: 0.97;')
      expect(albumCard).toContain('card-press-scale')
      expect(playlistCards).toContain('card-press-scale')
    })

    it('侧栏点击有图标落定回弹，主应用挂载全局松开反馈并支持降级', async () => {
      // Sidebar 点击后挂 .sidebar-nav-icon-click 的 DOM 行为由 Sidebar.test.tsx 覆盖；此处保留 CSS 与 App 接线契约。
      const sidebarCss = await read('src/styles/sidebar.css')
      const app = await read('src/App.tsx')
      const utilities = await read('src/styles/base/utilities.css')
      expect(sidebarCss).toContain('@keyframes sidebar-nav-icon-click {')
      expect(sidebarCss).toContain('.sidebar-nav-icon-click {')
      expect(sidebarCss).toContain(
        'animation: sidebar-nav-icon-click 300ms var(--md-ease-gravity-snap);'
      )
      expect(sidebarCss).toContain('html.low-performance .sidebar-nav-icon-click {')
      const m3Css = await read('src/styles/base/m3.css')
      expect(m3Css).toContain('.sidebar-nav-item:hover .sidebar-nav-icon {')
      expect(m3Css).toContain('scale: 1.035;')
      expect(m3Css).not.toContain(
        'box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 12%, transparent);'
      )
      expect(app).toContain('usePressReleaseFeedback()')
      expect(utilities).toContain('.card-press-scale {')
      expect(utilities).toContain('html.low-performance .card-press-scale')
      expect(utilities).toContain('html.low-performance .group:active .card-press-scale')
    })
  })

  describe('侧栏收起 / 展开动效', () => {
    it('sidebar.css 在 m3.css 之后加载，并能覆盖 .m3-state 的 transition 简写', async () => {
      const indexCss = await read('src/styles/index.css')
      const m3Index = indexCss.indexOf("@import './base/m3.css';")
      const sidebarIndex = indexCss.indexOf("@import './sidebar.css';")
      expect(m3Index).toBeGreaterThanOrEqual(0)
      expect(sidebarIndex).toBeGreaterThan(m3Index)

      const css = await read('src/styles/sidebar.css')
      const navBlock = css.slice(
        css.indexOf('.sidebar-nav-item.m3-state {'),
        css.indexOf('}', css.indexOf('.sidebar-nav-item.m3-state {')) + 1
      )
      // 宽度 / 外边距 / 左右内边距必须一起过渡，且高度固定不再参与过渡
      expect(navBlock).toContain('height: 3rem;')
      expect(navBlock).toContain('width var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
      expect(navBlock).toContain(
        'margin-left var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(navBlock).toContain(
        'padding-left var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(navBlock).toContain(
        'padding-right var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(navBlock).not.toContain('height var(')
      expect(navBlock).not.toContain('margin-left var(--md-dur-short)')

      const logoBlock = css.slice(
        css.indexOf('.sidebar-logo-button.m3-state {'),
        css.indexOf('}', css.indexOf('.sidebar-logo-button.m3-state {')) + 1
      )
      expect(logoBlock).toContain('width var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
    })

    it('收起快于展开，宽度与内部几何共用同一条无过冲缓出曲线', async () => {
      const css = await read('src/styles/sidebar.css')
      expect(css).toContain('--sidebar-motion-ease: cubic-bezier(0.33, 0, 0.2, 1);')
      expect(css).toContain('--sidebar-motion-duration: 280ms;')
      expect(css).toContain('--sidebar-motion-duration: 200ms;')
      expect(css).toContain('background-color 320ms cubic-bezier(0.33, 0, 0.67, 1)')
      expect(css).not.toContain('cubic-bezier(0.34, 1.56')

      const innerBlock = css.slice(
        css.indexOf('.sidebar-inner {'),
        css.indexOf('}', css.indexOf('.sidebar-inner {')) + 1
      )
      expect(innerBlock).toContain('transform: translateX(0);')
      expect(innerBlock).toContain(
        'transition: transform var(--sidebar-motion-duration) var(--sidebar-motion-ease);'
      )
      expect(innerBlock).toContain('contain: layout;')
      expect(css).toContain(
        ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-inner {\n  transform: translateX(-10px);\n}"
      )
    })

    it('文字只做透明度揭示 / 淡出，品牌文字用 transform 抵消内层平移，图标过渡 scale 属性', async () => {
      const css = await read('src/styles/sidebar.css')
      const labelBlock = css.slice(
        css.indexOf('.sidebar-nav-label {'),
        css.indexOf('}', css.indexOf('.sidebar-nav-label {')) + 1
      )
      expect(labelBlock).toContain('opacity: 1;')
      expect(labelBlock).toContain(
        'opacity var(--sidebar-label-duration) linear var(--sidebar-label-delay)'
      )
      expect(labelBlock).not.toContain('transform')

      const brandBlock = css.slice(
        css.indexOf('.sidebar-brand-text {'),
        css.indexOf('}', css.indexOf('.sidebar-brand-text {')) + 1
      )
      expect(brandBlock).toContain('transform: translateX(0);')
      expect(brandBlock).toContain(
        'transform var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(css).toContain(
        ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-brand-text {\n  opacity: 0;\n  transform: translateX(10px);\n}"
      )

      const logoBlock = css.slice(
        css.indexOf('.sidebar-logo-icon,'),
        css.indexOf('}', css.indexOf('.sidebar-logo-icon,')) + 1
      )
      expect(logoBlock).toContain('scale var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
      expect(logoBlock).not.toContain('transform var(')
    })

    it('Logo 行、主导航与 macOS 交通灯区共用同一节奏，并在减少动效时直接去掉过渡', async () => {
      const css = await read('src/styles/sidebar.css')
      const logoRow = css.slice(
        css.indexOf('.sidebar-logo-row {'),
        css.indexOf('}', css.indexOf('.sidebar-logo-row {')) + 1
      )
      expect(logoRow).toContain(
        'padding-top var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(logoRow).toContain(
        'padding-bottom var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )
      expect(logoRow).toContain(
        'margin-bottom var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )

      const traffic = css.slice(
        css.indexOf('[data-mac-traffic-zone] {'),
        css.indexOf('}', css.indexOf('[data-mac-traffic-zone] {')) + 1
      )
      expect(traffic).toContain('height var(--sidebar-motion-duration) var(--sidebar-motion-ease)')
      expect(traffic).toContain(
        'margin-bottom var(--sidebar-motion-duration) var(--sidebar-motion-ease)'
      )

      const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)')
      expect(reducedStart).toBeGreaterThanOrEqual(0)
      const reduced = css.slice(reducedStart)
      for (const selector of [
        '.sidebar-shell,',
        '.sidebar-inner,',
        '.sidebar-nav-item.m3-state,',
        '.sidebar-logo-button.m3-state,',
        '.sidebar-nav-label,',
        '.sidebar-brand-text,',
        '.sidebar-logo-icon,',
        '.sidebar-logo-glass,',
        '.sidebar-logo-row,',
        '.sidebar-nav-primary,',
        '.sidebar-nav-slot--collapsible,',
        '[data-mac-traffic-zone]',
      ]) {
        expect(reduced, `减少动效规则缺少 ${selector}`).toContain(selector)
      }
      expect(reduced).toContain('transition: none !important;')
    })

    it('收起时历史 / 隐藏先淡出再回收占位，展开时延迟展开并淡入', async () => {
      const css = await read('src/styles/sidebar.css')
      expect(css).toContain('.sidebar-nav-slot + .sidebar-nav-slot {')
      const expandedBlock = css.slice(
        css.indexOf('.sidebar-nav-slot--collapsible {'),
        css.indexOf('}', css.indexOf('.sidebar-nav-slot--collapsible {')) + 1
      )
      expect(expandedBlock).toContain('height: 3rem;')
      expect(expandedBlock).toContain('opacity: 1;')
      expect(expandedBlock).toContain('overflow: visible;')
      expect(expandedBlock).not.toContain('overflow: hidden;')
      expect(expandedBlock).toContain('height 160ms var(--sidebar-motion-ease) 40ms')
      expect(expandedBlock).toContain('opacity 140ms linear 90ms')
      expect(expandedBlock).toContain('visibility 0s linear 0s')

      const collapsedBlock = css.slice(
        css.indexOf(
          ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-nav-slot--collapsible {"
        ),
        css.indexOf(
          '}',
          css.indexOf(
            ".sidebar-shell[data-sidebar-collapsed='true'] .sidebar-nav-slot--collapsible {"
          )
        ) + 1
      )
      expect(collapsedBlock).toContain('height: 0;')
      expect(collapsedBlock).toContain('margin-top: 0;')
      expect(collapsedBlock).toContain('opacity: 0;')
      expect(collapsedBlock).toContain('overflow: hidden;')
      expect(collapsedBlock).toContain('visibility: hidden;')
      expect(collapsedBlock).toContain('pointer-events: none;')
      expect(collapsedBlock).toContain('opacity 70ms linear 0s')
      expect(collapsedBlock).toContain('height 120ms var(--sidebar-motion-ease) 80ms')
      expect(collapsedBlock).toContain('visibility 0s linear 200ms')
    })

    it('主导航用 wrapper 管理项间距，历史 / 隐藏收起时保留挂载以承载过渡', async () => {
      // 槽位保留挂载 / data-sidebar-nav-slot / aria-hidden 已由 Sidebar.test.tsx 的 DOM 行为测试覆盖；
      // 此处仅保留旧纵向 spacing 类不再回归的静态锚点。
      const source = await read('src/components/Sidebar.tsx')
      expect(source).not.toContain('sidebar-nav-primary space-y-1')
    })
  })

  describe('EntityRail 选中弹跳动效降级（S2-14）', () => {
    it('默认保留选中弹性反馈动画', async () => {
      const css = await read('src/styles/base/m3.css')
      expect(css).toMatch(
        /\.entity-rail-item-selection-pop\s*\{\s*animation:\s*entity-rail-select-pop\s+420ms/
      )
    })

    it('prefers-reduced-motion 下禁用选中弹跳动画', async () => {
      const css = await read('src/styles/base/m3.css')
      const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)')
      expect(reducedStart).toBeGreaterThan(-1)
      const reduced = css.slice(reducedStart, css.indexOf('html.low-performance', reducedStart))
      expect(reduced).toMatch(/\.entity-rail-item-selection-pop\s*\{\s*animation:\s*none;?\s*\}/)
    })

    it('低性能模式同样禁用选中弹跳动画', async () => {
      const css = await read('src/styles/base/m3.css')
      const lowStart = css.indexOf('html.low-performance')
      expect(lowStart).toBeGreaterThan(-1)
      const low = css.slice(lowStart)
      expect(low).toMatch(
        /html\.low-performance\s+\.entity-rail-item-selection-pop\s*\{\s*animation:\s*none;?\s*\}/
      )
    })
  })
})
