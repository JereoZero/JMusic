import { describe, it, expect } from 'vitest'

async function readFile(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

function countOccurrences(source: string, needle: string): number {
  return source.split(needle).length - 1
}

async function collectSourceFiles(): Promise<string[]> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接遍历源码做契约检查
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  const files: string[] = []
  const walk = (dir: string) => {
    const entries = fs.readdirSync(`${cwd}/${dir}`, { withFileTypes: true }) as Array<{
      name: string
      isDirectory(): boolean
      isFile(): boolean
    }>
    for (const entry of entries) {
      if (entry.name === '__tests__') continue
      const relative = `${dir}/${entry.name}`
      if (entry.isDirectory()) {
        walk(relative)
      } else if (
        entry.isFile() &&
        /\.(?:ts|tsx)$/.test(entry.name) &&
        !/\.(?:test|spec)\./.test(entry.name)
      ) {
        files.push(relative)
      }
    }
  }
  walk('src')
  return files.sort()
}

describe('通用按钮悬停背景缩放反馈', () => {
  it('普通 m3-state 按钮统一按底栏上一首 / 下一首的节奏缩放状态层，并排除整行控件与自定义控件', async () => {
    const css = await readFile('src/styles/base/m3.css')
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
    const themeCard = await readFile('src/components/settings/BackgroundSettingsCard.tsx')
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
      const source = await readFile(file)
      expect(source, `${file} 缺少设置页统一悬停缩放`).toContain(sharedMotion)
    }
    // 关于与帮助页的按钮已统一收口到共享按钮样式类
    const aboutSource = await readFile('src/components/settings/SettingsAboutSection.tsx')
    expect(aboutSource).toContain("from './settingsContentClasses'")
    const buttonStyles = await readFile('src/components/settings/settingsCardStyles.ts')
    expect(buttonStyles.match(/dock-hover-scale \[--dock-hover-scale:1\.05\]/g)?.length).toBe(3)
    expect(buttonStyles).not.toContain('active:scale-[0.98]')
    const about = await readFile('src/components/settings/SettingsAboutSection.tsx')
    expect(about).not.toContain('active:scale-[0.98]')
    const agent = await readFile('src/components/settings/SettingsAgentTab.tsx')
    expect(agent).not.toContain('active:scale-[0.98]')
  })

  it('带常驻底色 / 外边框的胶囊按钮由独立背景层按播放全部节奏缩放，文字与图标保持固定', async () => {
    const utilities = await readFile('src/styles/base/utilities.css')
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

    const nowPlaying = await readFile('src/components/NowPlayingButton.tsx')
    expect(nowPlaying).toContain('now-playing-button hover-pill m3-state')
    expect(nowPlaying).toContain('relative z-10 whitespace-nowrap')
    expect(nowPlaying).toContain('hover-pill-bg now-playing-button-bg')
    const surfaceStart = nowPlaying.indexOf('hover-pill-bg now-playing-button-bg')
    expect(nowPlaying.slice(surfaceStart)).toContain(
      'style={useFlatSurface ? { backgroundColor: playerBarSurface } : undefined}'
    )

    const playlist = await readFile('src/components/playlist/PlaylistDetail.tsx')
    expect(playlist).toContain('hover-pill m3-state inline-flex items-center gap-2 h-11')
    expect(playlist).toContain(
      '<span aria-hidden="true" className="hover-pill-bg bg-white/[0.06]" />'
    )
    expect(playlist).toContain('<ListPlus size={16} className="relative z-10" />')
    expect(playlist).toContain('<span className="relative z-10">添加歌曲</span>')
  })

  it('歌词页与歌词菜单按钮统一走 Dock 整颗缩放，不残留 framer-motion 或旧 active:scale', async () => {
    const normal = await readFile('src/components/player/LyricsNormalLayout.tsx')
    expect(normal).not.toContain("from 'framer-motion'")
    expect(normal).toContain(
      'm3-state dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.94]'
    )

    const view = await readFile('src/views/LyricsView.tsx')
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

    const menu = await readFile('src/components/player/LyricsFontMenu.tsx')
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
      const source = await readFile(file)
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
      const source = await readFile(file)
      expect(source, `${file} 清空按钮缺少 Dock 缩放`).toContain(motion)
    }
  })

  it('统计胶囊、分段筛选与清除歌手筛选 X 统一 Dock / gravity 反馈', async () => {
    const entity = await readFile('src/components/albums/EntityDetail.tsx')
    expect(entity).not.toContain('active:scale-95')
    expect(entity).not.toContain('transition-[background-color,border-color,color,transform]')
    expect(entity).toContain('dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95]')

    const gridParts = await readFile('src/components/albums/AlbumsGridParts.tsx')
    expect(gridParts).toContain(
      'm3-state gravity-press-soft px-3 h-8 rounded-full text-[12px] font-medium whitespace-nowrap'
    )

    const pane = await readFile('src/views/albums/AlbumsGridPane.tsx')
    expect(pane).toContain(
      'm3-state dock-hover-scale [--dock-hover-scale:1.06] [--dock-press-scale:0.94]'
    )
  })

  it('歌单新建占位卡整卡 Dock 1.03 / 0.98，内层加号悬停 1.04', async () => {
    const cards = await readFile('src/components/playlist/PlaylistCards.tsx')
    expect(cards).toContain('dock-hover-scale [--dock-hover-scale:1.03] [--dock-press-scale:0.98]')
    expect(cards).toContain('dock-hover-group-scale [--dock-hover-scale:1.04]')
    expect(cards).not.toContain('active:scale-[0.98]')
    expect(cards).not.toContain('--dock-hover-scale:1.08')
  })

  it('Dock 默认倍率使用零优先级 :where，组件自定义倍率可以覆盖默认值', async () => {
    const css = await readFile('src/styles/base/utilities.css')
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
      const source = await readFile(file)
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
      const source = await readFile(file)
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
      const source = await readFile(file)
      expect(source, `${file} 缺少关闭/图标按钮 Dock 1.05/0.95`).toContain(closeMotion)
    }

    const actionMotion =
      'm3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97]'
    const compactMotion =
      'm3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96]'
    const alert = await readFile('src/components/AlertDialog.tsx')
    expect(countOccurrences(alert, actionMotion)).toBe(2)
    const dialogs = await readFile('src/components/PlaylistDialogs.tsx')
    expect(countOccurrences(dialogs, actionMotion)).toBe(2)
    expect(countOccurrences(dialogs, closeMotion)).toBe(1)
    const miniPopup = await readFile('src/components/miniPopup/MiniPopupPlaylistPanel.tsx')
    expect(countOccurrences(miniPopup, actionMotion)).toBe(2)
    expect(countOccurrences(miniPopup, compactMotion)).toBe(2)
    const addSongs = await readFile('src/components/playlist/AddSongsToPlaylistPanel.tsx')
    expect(addSongs).toContain(compactMotion)
    expect(countOccurrences(addSongs, actionMotion)).toBe(2)
    const addTo = await readFile('src/components/playlist/AddToPlaylistPanel.tsx')
    expect(countOccurrences(addTo, actionMotion)).toBe(2)
    expect(countOccurrences(addTo, compactMotion)).toBe(3)
    expect(addTo).toContain(
      "const ROW_CLASS = 'm3-state w-full flex items-center gap-3 px-3 py-2 rounded-[12px] text-left'"
    )
    const playlists = await readFile('src/views/PlaylistsView.tsx')
    expect(playlists).toContain(
      'm3-state dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.97] inline-flex items-center gap-1.5 h-10 px-4'
    )
    for (const file of [
      'src/components/artist/ArtistCoverPicker.tsx',
      'src/components/playlist/PlaylistCoverPicker.tsx',
    ]) {
      const source = await readFile(file)
      expect(countOccurrences(source, compactMotion)).toBe(2)
    }
    const palette = await readFile('src/components/GlobalCommandPalette.tsx')
    expect(palette).toContain(compactMotion)
    expect(palette).toContain('dock-hover-scale [--dock-hover-scale:1.1] [--dock-press-scale:0.94]')
    expect(palette).toContain(
      "'w-full flex items-center gap-3 px-3 h-11 rounded-[12px] text-left transition-colors'"
    )
    const props = await readFile('src/components/SongPropertiesDialog.tsx')
    expect(
      countOccurrences(
        props,
        'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.04] [--dock-press-scale:0.96]'
      )
    ).toBe(3)
    const fontMenu = await readFile('src/components/player/LyricsFontMenu.tsx')
    expect(
      countOccurrences(
        fontMenu,
        'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.02] [--dock-press-scale:0.98]'
      )
    ).toBe(2)
    expect(countOccurrences(fontMenu, '[--dock-hover-scale:1.05] [--dock-press-scale:0.95]')).toBe(
      4
    )
    expect(countOccurrences(fontMenu, '[--dock-hover-scale:1.04] [--dock-press-scale:0.96]')).toBe(
      2
    )
    const queueItem = await readFile('src/components/player/QueueItem.tsx')
    expect(countOccurrences(queueItem, closeMotion)).toBe(2)
    expect(await readFile('src/components/player/QueueNoMatchState.tsx')).toContain(compactMotion)
  })

  it('全量非测试源码不再残留旧 active:scale / group-active:scale，封面与歌词浮动按钮统一接入 Dock', async () => {
    const files = await collectSourceFiles()
    expect(files.length).toBeGreaterThan(100)

    const offenders: string[] = []
    for (const file of files) {
      const source = await readFile(file)
      if (/(?:group-)?active:scale-/.test(source)) offenders.push(file)
    }
    expect(offenders, `以下文件仍残留旧按压 CSS 缩放：${offenders.join(', ')}`).toEqual([])

    for (const file of [
      'src/components/player/CoverPlayButton.tsx',
      'src/components/player/MiniQueuePanel.tsx',
      'src/components/player/LyricsPane.tsx',
    ]) {
      const source = await readFile(file)
      expect(source, `${file} 未接入 Dock 反馈`).toContain('dock-hover-scale')
    }

    const lyricsPane = await readFile('src/components/player/LyricsPane.tsx')
    expect(lyricsPane).not.toContain('whileHover')
    expect(lyricsPane).not.toContain('whileTap')
  })

  it('正在播放背景层接管主题表面、毛玻璃与低性能规则', async () => {
    const backgroundTheme = await readFile('src/styles/background-theme.css')
    expect(backgroundTheme).toContain('.now-playing-button-bg {')
    expect(backgroundTheme).toContain('.main-bg-theme-shell .now-playing-button-bg {')
    expect(backgroundTheme).toContain('.main-bg-glass-shell .now-playing-button-bg {')
    expect(backgroundTheme).toContain(
      '.main-bg-glass-shell[data-main-background-kind] .now-playing-button-bg {'
    )
    expect(backgroundTheme).not.toMatch(/\.now-playing-button\s*\{/)

    const performance = await readFile('src/styles/performance.css')
    expect(performance).toContain('html.low-performance .now-playing-button-bg,')
  })
})
