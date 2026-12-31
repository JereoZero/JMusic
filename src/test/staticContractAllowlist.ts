/**
 * 静态契约测试 allowlist 规范与登记表。
 *
 * 规则：
 * 1. 任何读取生产源码（CSS/TS/TSX/配置文本）做字符串/结构断言的测试，
 *    都必须在 STATIC_CONTRACT_ALLOWLIST 登记后才能长期保留；
 * 2. 每条必须写明 testFile、sources、owner、reviewBy（YYYY-MM-DD）和 rationale；
 * 3. 新增静态契约测试不得绕过登记；1A 本批只落基础设施与规范，
 *    存量测试暂不批量迁移，1B 映射表经 9号确认后逐项登记。
 */

export interface StaticContractAllowlistEntry {
  /** 静态契约测试文件（仓库相对路径） */
  testFile: string
  /** 被测试读取的生产源码（仓库相对路径） */
  sources: string[]
  /** 领域负责人（如：1号（组件）、2号（视觉2）） */
  owner: string
  /** 复核期限（YYYY-MM-DD）；到期前由 owner 转换或向 9号申请续期 */
  reviewBy: string
  /** 保留该源码断言的契约理由与转换计划 */
  rationale: string
}

/** 1A 初始为空；1B 仅登记经 9号 确认的集中动效契约文件。 */
export const STATIC_CONTRACT_ALLOWLIST: readonly StaticContractAllowlistEntry[] = [
  {
    testFile: 'src/styles/__tests__/motionCssContracts.test.ts',
    sources: [
      'src/styles/base/animations.css',
      'src/styles/settings.css',
      'src/App.tsx',
      'src/components/DropImportOverlay.tsx',
      'src/components/albums/EntityDetail.tsx',
      'src/components/playlist/PlaylistDetail.tsx',
      'src/components/player/QueueFilterBar.tsx',
      'src/components/settings/UiScaleSection.tsx',
      'src/hooks/useSkeletonCrossfade.ts',
      'src/components/SongList.tsx',
      'src/views/albums/AlbumsGridPane.tsx',
    ],
    owner: '1号（组件）',
    reviewBy: '2027-03-31',
    rationale:
      '1B 非活跃样式测试集中契约：保留 CSS 动效/降级/性能规则与少量无 DOM 覆盖的接线锚点；2027-03-31 前由 1号逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/miniGlassContracts.test.ts',
    sources: [
      'src/styles/background-theme.css',
      'src/styles/performance.css',
      'src/styles/mini-popup.css',
      'src/utils/miniPopup.ts',
      'src-tauri/src/main.rs',
      'src-tauri/src/window_health.rs',
      'src/aura/AuraRoot.tsx',
      'src/aura/AuraTransitionStage.tsx',
      'src/utils/auraTransitionMotion.ts',
      'src/views/LyricsView.tsx',
      'src/styles/base/animations.css',
      'src/styles/lyrics/style2.css',
      'src/hooks/useNativeMini.ts',
      'src/hooks/useMiniTransition.ts',
      'src-tauri/src/native_mini.rs',
      'src-tauri/native/macos/JlocalNativeMini.swift',
      'src/styles/base/base.css',
      'src/styles/lyrics/apple-css.css',
      'src/styles/base/utilities.css',
    ],
    owner: '5号（小窗/Aura）',
    reviewBy: '2027-03-31',
    rationale:
      '5号第二批小窗/Aura 玻璃与转场集中契约：保留 CSS 玻璃/降级/动效阈值与 Rust/Swift 跨文件时长、接线锚点；2027-03-31 前由 5号逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/interactionMotionContracts.test.ts',
    sources: [
      'src/App.tsx',
      'src/components/albums/AlbumCoverCard.tsx',
      'src/components/albums/AlbumsGridParts.tsx',
      'src/components/albums/EntityDetail.tsx',
      'src/components/AlertDialog.tsx',
      'src/components/artist/ArtistCoverPicker.tsx',
      'src/components/ArtistCoverDialog.tsx',
      'src/components/ErrorBoundary.tsx',
      'src/components/GlobalCommandPalette.tsx',
      'src/components/miniPopup/MiniPopupPlaylistPanel.tsx',
      'src/components/NowPlayingButton.tsx',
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
      'src/components/settings/settingsContentClasses.ts',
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
      'src/components/Sidebar.tsx',
      'src/components/songList/songListShared.ts',
      'src/components/SongPropertiesDialog.tsx',
      'src/components/ViewHeader.tsx',
      'src/components/windowControls/WindowsWindowControls.tsx',
      'src/styles/background-theme.css',
      'src/styles/base/m3.css',
      'src/styles/base/tokens.css',
      'src/styles/base/utilities.css',
      'src/styles/index.css',
      'src/styles/performance.css',
      'src/styles/sidebar.css',
      'src/views/albums/AlbumsGridPane.tsx',
      'src/views/LyricsView.tsx',
      'src/views/PlaylistsView.tsx',
    ],
    owner: '2号（视觉2 / 动效）',
    reviewBy: '2027-03-31',
    rationale:
      '第二阶段动效测试治理：将 hover/click/sidebar 三份静态源码断言收敛为 node 集中契约，保留 CSS 动效、Dock 倍率与组件接线锚点；全仓扫描改为显式清单；2027-03-31 前逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/playbackFeedbackContracts.test.ts',
    sources: [
      'src/components/albums/EntityDetail.tsx',
      'src/components/playlist/PlaylistDetail.tsx',
      'src/components/player/CoverPlayButton.tsx',
      'src/styles/base/utilities.css',
      'src/components/PlayerBar.tsx',
      'src/components/player/PlaybackControls.tsx',
      'src/components/player/VolumeControl.tsx',
      'src/components/PlayAllButton.tsx',
    ],
    owner: '2号（视觉2 / 动效）',
    reviewBy: '2027-03-31',
    rationale:
      '第二阶段 b 组动效反馈小包：将 PlaybackFeedbackMotion 与 usePressFlash 中的 CSS/调用点源码断言收敛为 node 集中契约，保留 S4-12 封面播放降级与 S4-13 脉冲环清理锚点；hook 计时/变量隔离行为仍由 usePressFlash.test.tsx 覆盖；2027-03-31 前逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/coverMotionContracts.test.ts',
    sources: [
      'src/styles/base/utilities.css',
      'src/hooks/useCrispHoverCover.ts',
      'src/components/PlayerBar.tsx',
      'src/components/player/lyrics/LyricsDockControls.tsx',
    ],
    owner: '8号（封面媒体）',
    reviewBy: '2027-03-31',
    rationale:
      '8号第二批封面动效测试收口：保留底栏/歌词退出封面清晰缩放、设备像素对齐与左下歌曲信息固定文字的 CSS/接线静态契约；行为动画由 useCrispHoverCover.test.ts 与 PlayerBar.test.tsx 覆盖；2027-03-31 前由 8号逐项转行为或向 9号申请续期。',
  },
  {
    testFile: 'src/styles/__tests__/lyricsStyleContracts.test.ts',
    sources: [
      'src/styles/index.css',
      'src/styles/lyrics/common.css',
      'src/styles/lyrics/style4.css',
      'src/styles/base/base.css',
      'src/components/player/LyricsWindowsImmersive.tsx',
      'src/styles/lyrics/apple-css.css',
      'src/styles/lyrics/apple-token.css',
      'src/views/LyricsView.tsx',
    ],
    owner: '3号（歌词）',
    reviewBy: '2027-03-31',
    rationale:
      '3号第二批歌词样式集中契约：保留顶部控件/11-12 视觉分叉与 Apple 6/7 号 CSS 视觉/动效规则及少量无 DOM 覆盖的接线锚点（Windows fx 槽位、LyricsView 字号控件类）；2027-03-31 前由 3号逐项转行为或向 9号申请续期。',
  },
]

const REPO_PATH_PATTERN = /^(?:src|scripts|src-tauri)\//
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/** 校验登记项（返回问题列表，空数组表示通过）；供 1B 落地及后续门禁复用。 */
export function validateStaticContractAllowlist(
  entries: readonly StaticContractAllowlistEntry[],
  today = new Date()
): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  const todayIso = today.toISOString().slice(0, 10)

  for (const [index, entry] of entries.entries()) {
    const label = `allowlist[${index}] ${entry.testFile || '<empty>'}`
    if (!entry.testFile || !REPO_PATH_PATTERN.test(entry.testFile)) {
      problems.push(`${label}: testFile 必须是仓库内 src/scripts/src-tauri 相对路径`)
    }
    if (!entry.testFile.includes('__tests__/') && !entry.testFile.includes('.test.')) {
      problems.push(`${label}: testFile 必须指向测试文件`)
    }
    if (!Array.isArray(entry.sources) || entry.sources.length === 0) {
      problems.push(`${label}: sources 不能为空`)
    } else {
      for (const source of entry.sources) {
        if (!REPO_PATH_PATTERN.test(source)) {
          problems.push(`${label}: source 路径无效: ${source}`)
        }
      }
    }
    if (!entry.owner || entry.owner.trim() === '') {
      problems.push(`${label}: owner 不能为空`)
    }
    if (!DATE_PATTERN.test(entry.reviewBy)) {
      problems.push(`${label}: reviewBy 必须是 YYYY-MM-DD`)
    } else if (entry.reviewBy < todayIso) {
      problems.push(`${label}: 已超过复核期限 ${entry.reviewBy}`)
    }
    if (!entry.rationale || entry.rationale.trim() === '') {
      problems.push(`${label}: rationale 不能为空`)
    }
    const key = `${entry.testFile}\n${entry.sources.join('\n')}`
    if (seen.has(key)) problems.push(`${label}: 重复登记`)
    seen.add(key)
  }

  return problems
}
