import { describe, it, expect } from 'vitest'
import type { PlaylistSummary } from '../../types'
import type { MiniPopupPayload } from '../miniPopupProtocol'
import { resolveMiniPopupCapabilities } from '../miniPopupProtocol'
import { buildMiniMenuModel, buildMiniSubmenuModel } from '../miniMenuModel'

describe('resolveMiniPopupCapabilities（版次能力解析）', () => {
  it('把退出目标与设置入口收敛成同一份弹窗能力开关', () => {
    expect(resolveMiniPopupCapabilities({ activationMode: 'exit', settingsEntry: false })).toEqual({
      exitTarget: 'main',
      showSettings: false,
    })
    expect(resolveMiniPopupCapabilities({ activationMode: 'lyrics', settingsEntry: true })).toEqual(
      {
        exitTarget: 'lyrics',
        showSettings: true,
      }
    )
  })
})

const SONG = {
  id: '1',
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 200,
  path: '/music/1.mp3',
  created_at: '2026-01-01T00:00:00Z',
}

const PAYLOAD: Pick<
  MiniPopupPayload,
  'song' | 'liked' | 'lyricsOpen' | 'queueOpen' | 'capabilities'
> = {
  song: SONG,
  liked: false,
  lyricsOpen: false,
  queueOpen: false,
  capabilities: { exitTarget: 'lyrics', showSettings: true },
}

const PLAYLISTS: PlaylistSummary[] = [{ id: 'pl-1', name: '通勤', song_count: 2, cover_path: null }]

const t = (zh: string) => zh

describe('buildMiniMenuModel（统一菜单数据源）', () => {
  it('按能力注入 Aura 设置入口，其余菜单项与顺序稳定', () => {
    const model = buildMiniMenuModel({ payload: PAYLOAD, t })
    expect(model.ariaLabel).toBe('mini 播放器操作')
    expect(model.entries.map((entry) => (entry.kind === 'separator' ? '---' : entry.id))).toEqual([
      'toggle-lyrics',
      'toggle-queue',
      '---',
      'switch-playlist',
      'add-to-playlist',
      '---',
      'settings',
    ])
  })

  it('showSettings=false 时不生成设置入口和多余分割线', () => {
    const model = buildMiniMenuModel({
      payload: { ...PAYLOAD, capabilities: { exitTarget: 'main', showSettings: false } },
      t,
    })
    expect(model.entries.map((entry) => (entry.kind === 'separator' ? '---' : entry.id))).toEqual([
      'toggle-lyrics',
      'toggle-queue',
      '---',
      'switch-playlist',
      'add-to-playlist',
    ])
  })
})

describe('buildMiniSubmenuModel（统一二级菜单数据源）', () => {
  it('加入歌单：标题、歌曲路径动作与已收藏禁用/勾选状态', () => {
    const model = buildMiniSubmenuModel({
      kind: 'add-to-playlist',
      payload: { ...PAYLOAD, liked: true },
      playlists: PLAYLISTS,
      loading: false,
      loadError: false,
      t,
    })
    expect(model.ariaLabel).toBe('加入歌单')
    const liked = model.entries.find((entry) => entry.kind === 'row' && entry.id === 'add-liked')
    expect(liked).toMatchObject({
      kind: 'row',
      label: '我喜欢',
      icon: 'heart',
      disabled: true,
      checked: true,
    })
    const playlist = model.entries.find(
      (entry) => entry.kind === 'row' && entry.id === 'playlist-pl-1'
    )
    expect(playlist).toMatchObject({
      kind: 'row',
      label: '通勤',
      action: {
        type: 'add-to-playlist',
        path: SONG.path,
        playlistId: 'pl-1',
        playlistName: '通勤',
      },
    })
  })

  it('歌单加载失败与空态使用非按钮占位行，切换歌单动作仍可回传', () => {
    const errorModel = buildMiniSubmenuModel({
      kind: 'switch-playlist',
      payload: PAYLOAD,
      playlists: [],
      loading: false,
      loadError: true,
      t,
    })
    expect(
      errorModel.entries.find((entry) => entry.kind === 'row' && entry.id === 'playlists-error')
    ).toMatchObject({
      placeholder: true,
      label: '加载歌单失败',
    })
  })
})
