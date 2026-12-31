import type { PlaylistSummary } from '../types'
import type { MiniPopupAction, MiniPopupPayload, MiniPopupSubmenuKind } from './miniPopupProtocol'

export type MiniMainMenuIcon =
  'mic-vocal' | 'list-music' | 'repeat' | 'list-plus' | 'sliders-vertical'

export type MiniSubmenuIcon = 'heart' | 'folder' | 'list-music' | 'plus'

export type MiniMenuEntry =
  | { kind: 'separator'; id: string }
  | {
      kind: 'action'
      id: string
      label: string
      icon: MiniMainMenuIcon
      action: MiniPopupAction
    }
  | {
      kind: 'submenu'
      id: MiniPopupSubmenuKind
      label: string
      icon: MiniMainMenuIcon
    }

export interface MiniMenuModel {
  ariaLabel: string
  entries: MiniMenuEntry[]
}

export type MiniSubmenuEntry =
  | { kind: 'separator'; id: string }
  | {
      kind: 'row'
      id: string
      label: string
      icon: MiniSubmenuIcon | null
      action?: MiniPopupAction
      disabled?: boolean
      checked?: boolean
      /** 加载/失败/空态占位行：渲染为非按钮的 role=menuitem，带 aria-disabled */
      placeholder?: boolean
    }

export interface MiniSubmenuModel {
  ariaLabel: string
  entries: MiniSubmenuEntry[]
}

type Translate = (zh: string) => string

/**
 * 统一小窗右键主菜单数据源（纯函数，无 React / Tauri 依赖）。
 * 目前由 Aura Windows 弹窗端到端消费；标准/Pro 迁移到统一菜单后复用同一入口。
 * 版次差异只通过 payload.capabilities 注入：showSettings 控制「设置」入口，
 * exitTarget 保留给统一退出项（标准/Pro 主界面，Aura 歌词）。
 */
export function buildMiniMenuModel({
  payload,
  t,
}: {
  payload: Pick<MiniPopupPayload, 'song' | 'lyricsOpen' | 'queueOpen' | 'capabilities'>
  t: Translate
}): MiniMenuModel {
  const entries: MiniMenuEntry[] = [
    {
      kind: 'action',
      id: 'toggle-lyrics',
      label: payload.lyricsOpen ? t('隐藏小窗歌词') : t('显示小窗歌词'),
      icon: 'mic-vocal',
      action: { type: 'toggle-lyrics' },
    },
    {
      kind: 'action',
      id: 'toggle-queue',
      label: payload.queueOpen ? t('隐藏播放列表') : t('显示播放列表'),
      icon: 'list-music',
      action: { type: 'toggle-queue' },
    },
    { kind: 'separator', id: 'separator-playlists' },
    {
      kind: 'submenu',
      id: 'switch-playlist',
      label: t('切换歌单'),
      icon: 'repeat',
    },
  ]

  if (payload.song) {
    entries.push({
      kind: 'submenu',
      id: 'add-to-playlist',
      label: t('加入歌单'),
      icon: 'list-plus',
    })
  }

  if (payload.capabilities.showSettings) {
    entries.push(
      { kind: 'separator', id: 'separator-settings' },
      {
        kind: 'submenu',
        id: 'settings',
        label: t('设置'),
        icon: 'sliders-vertical',
      }
    )
  }

  return { ariaLabel: t('mini 播放器操作'), entries }
}

function buildPlaylistRows({
  kind,
  path,
  playlists,
  loading,
  loadError,
  t,
}: {
  kind: 'switch-playlist' | 'add-to-playlist'
  path: string
  playlists: PlaylistSummary[]
  loading: boolean
  loadError: boolean
  t: Translate
}): MiniSubmenuEntry[] {
  if (loading) {
    return [
      {
        kind: 'row',
        id: 'playlists-loading',
        label: t('加载中...'),
        icon: null,
        placeholder: true,
      },
    ]
  }
  if (loadError) {
    return [
      {
        kind: 'row',
        id: 'playlists-error',
        label: t('加载歌单失败'),
        icon: null,
        placeholder: true,
      },
    ]
  }
  if (playlists.length === 0) {
    return [
      {
        kind: 'row',
        id: 'playlists-empty',
        label: t('还没有歌单'),
        icon: null,
        placeholder: true,
      },
    ]
  }

  return playlists.map((playlist): MiniSubmenuEntry => {
    if (kind === 'switch-playlist') {
      return {
        kind: 'row',
        id: `playlist-${playlist.id}`,
        label: playlist.name,
        icon: 'list-music',
        action: {
          type: 'switch-playlist',
          kind: 'playlist',
          playlistId: playlist.id,
          playlistName: playlist.name,
        },
      }
    }

    return {
      kind: 'row',
      id: `playlist-${playlist.id}`,
      label: playlist.name,
      icon: 'list-music',
      disabled: !path,
      ...(path
        ? {
            action: {
              type: 'add-to-playlist' as const,
              path,
              playlistId: playlist.id,
              playlistName: playlist.name,
            },
          }
        : {}),
    }
  })
}

/** 统一小窗右键二级菜单数据源（切换歌单 / 加入歌单 / 设置）。 */
export function buildMiniSubmenuModel({
  kind,
  payload,
  playlists,
  loading,
  loadError,
  t,
}: {
  kind: MiniPopupSubmenuKind
  payload: Pick<MiniPopupPayload, 'song' | 'liked'>
  playlists: PlaylistSummary[]
  loading: boolean
  loadError: boolean
  t: Translate
}): MiniSubmenuModel {
  if (kind === 'settings') {
    return {
      ariaLabel: t('设置'),
      entries: [
        {
          kind: 'row',
          id: 'settings-select-folder',
          label: t('选择文件夹'),
          icon: 'folder',
          action: { type: 'select-folder' },
        },
      ],
    }
  }

  if (kind === 'switch-playlist') {
    return {
      ariaLabel: t('切换歌单'),
      entries: [
        {
          kind: 'row',
          id: 'switch-liked',
          label: t('我喜欢'),
          icon: 'heart',
          action: { type: 'switch-playlist', kind: 'liked' },
        },
        {
          kind: 'row',
          id: 'switch-local',
          label: t('本地'),
          icon: 'folder',
          action: { type: 'switch-playlist', kind: 'local' },
        },
        { kind: 'separator', id: 'separator-playlists' },
        ...buildPlaylistRows({
          kind,
          path: '',
          playlists,
          loading,
          loadError,
          t,
        }),
      ],
    }
  }

  const song = payload.song
  const path = song?.path ?? ''
  const liked = payload.liked
  return {
    ariaLabel: t('加入歌单'),
    entries: [
      {
        kind: 'row',
        id: 'add-liked',
        label: t('我喜欢'),
        icon: 'heart',
        disabled: !song || liked,
        checked: liked,
        ...(song ? { action: { type: 'add-liked' as const, path } } : {}),
      },
      { kind: 'separator', id: 'separator-playlists' },
      ...buildPlaylistRows({
        kind,
        path,
        playlists,
        loading,
        loadError,
        t,
      }),
      { kind: 'separator', id: 'separator-new' },
      {
        kind: 'row',
        id: 'new-playlist',
        label: t('新建歌单…'),
        icon: 'plus',
        disabled: !song,
        ...(song ? { action: { type: 'new-playlist' as const, path } } : {}),
      },
    ],
  }
}
