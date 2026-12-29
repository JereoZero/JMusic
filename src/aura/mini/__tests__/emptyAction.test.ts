import { describe, expect, it } from 'vitest'
import { resolveAuraMiniEmptyActionKind } from '../emptyAction'

describe('resolveAuraMiniEmptyActionKind', () => {
  it('有当前歌曲或曲库仍在加载时不显示空状态入口', () => {
    expect(
      resolveAuraMiniEmptyActionKind({ hasCurrentSong: true, libraryLoading: false, songCount: 0 })
    ).toBeNull()
    expect(
      resolveAuraMiniEmptyActionKind({ hasCurrentSong: false, libraryLoading: true, songCount: 5 })
    ).toBeNull()
  })

  it('空曲库选择文件夹，已有曲库直接播放本地', () => {
    expect(
      resolveAuraMiniEmptyActionKind({ hasCurrentSong: false, libraryLoading: false, songCount: 0 })
    ).toBe('choose-folder')
    expect(
      resolveAuraMiniEmptyActionKind({ hasCurrentSong: false, libraryLoading: false, songCount: 3 })
    ).toBe('play-local')
  })
})
