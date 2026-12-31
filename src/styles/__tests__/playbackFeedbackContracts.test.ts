// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'
import {
  STATIC_CONTRACT_ALLOWLIST,
  validateStaticContractAllowlist,
} from '../../test/staticContractAllowlist'

const TEST_FILE = 'src/styles/__tests__/playbackFeedbackContracts.test.ts'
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

describe('2号播放反馈与脉冲环集中契约（node）', () => {
  beforeAll(() => {
    expect(validateStaticContractAllowlist(STATIC_CONTRACT_ALLOWLIST)).toEqual([])
  })

  describe('封面播放触发器动效降级（S4-12）', () => {
    it('封面播放触发器由共享 CoverPlayButton 提供，两处详情均复用且不播放外扩色环', async () => {
      const entity = await read('src/components/albums/EntityDetail.tsx')
      const playlist = await read('src/components/playlist/PlaylistDetail.tsx')
      const coverPlayButton = await read('src/components/player/CoverPlayButton.tsx')
      const css = await read('src/styles/base/utilities.css')

      expect(coverPlayButton).toContain('play-cover-trigger')
      expect(coverPlayButton).toContain('play-cover-orb')
      expect(coverPlayButton).toContain('play-cover-scrim')
      expect(coverPlayButton).not.toContain('usePressFlash')
      expect(coverPlayButton).not.toContain("trigger('cover-play')")
      expect(coverPlayButton).not.toContain('flashStyle')
      expect(css).not.toContain('.play-cover-orb::after')
      expect(css).not.toContain('.play-cover-orb.is-flash-a::after')
      expect(css).not.toContain('.play-cover-orb.is-flash-b::after')

      for (const source of [entity, playlist]) {
        expect(source).toContain("import CoverPlayButton from '../player/CoverPlayButton'")
        expect(source).toContain('<CoverPlayButton')
        expect(source).not.toContain('play-cover-trigger')
        expect(source).not.toContain('flashStyle')
      }
    })

    it('底栏普通按钮悬停只缩放背景圆，不缩放按钮本体（图标保持固定）', async () => {
      const css = await read('src/styles/base/utilities.css')
      const main = css.slice(0, css.indexOf('@media (prefers-reduced-motion: reduce)'))
      expect(main).not.toMatch(/\.pb-btn:hover\s*\{[^}]*transform\s*:/)
      expect(main).toMatch(/\.pb-btn:hover::before\s*\{[^}]*transform:\s*scale\(1\.16\)/)
      expect(main).toMatch(/\.pb-btn:active::before\s*\{[^}]*transform:\s*scale\(1\.06\)/)
    })

    it('reduced-motion 下覆盖父按钮 hover/active/focus 缩放与内圆 group-* 缩放', async () => {
      const css = await read('src/styles/base/utilities.css')
      const reducedStart = css.indexOf('@media (prefers-reduced-motion: reduce)')
      const lowStart = css.indexOf('html.low-performance', reducedStart)
      expect(reducedStart).toBeGreaterThan(-1)
      expect(lowStart).toBeGreaterThan(reducedStart)
      const reduced = css.slice(reducedStart, lowStart)

      expect(reduced).toMatch(
        /\.pb-btn,\s*\.play-all-pill,\s*(?:\.play-all-pill-bg,\s*\.play-all-pill-bg::after,\s*)?\.play-cover-trigger,\s*\.play-cover-orb\s*\{[^}]*transition:\s*none/
      )
      for (const selector of [
        '.play-cover-trigger:hover',
        '.play-cover-trigger:active',
        '.play-cover-trigger:focus-visible',
        '.play-cover-trigger:hover .play-cover-orb',
        '.play-cover-trigger:focus-visible .play-cover-orb',
        '.play-cover-trigger:active .play-cover-orb',
      ]) {
        expect(reduced).toContain(selector)
      }
      expect(reduced).toContain('transform: none !important')
    })

    it('低性能模式同样关闭封面父按钮/内圆缩放与脉冲动画', async () => {
      const css = await read('src/styles/base/utilities.css')
      const lowStart = css.indexOf('html.low-performance')
      expect(lowStart).toBeGreaterThan(-1)
      const low = css.slice(lowStart)

      for (const selector of [
        'html.low-performance .play-cover-trigger:hover',
        'html.low-performance .play-cover-trigger:active',
        'html.low-performance .play-cover-trigger:focus-visible',
        'html.low-performance .play-cover-trigger:hover .play-cover-orb',
        'html.low-performance .play-cover-trigger:focus-visible .play-cover-orb',
        'html.low-performance .play-cover-trigger:active .play-cover-orb',
      ]) {
        expect(low).toContain(selector)
      }
      expect(low).toContain('transform: none !important')
    })
  })

  describe('usePressFlash 静态样式与调用点契约（S4-13）', () => {
    it('utilities.css 不再为任何控件挂载扩散脉冲环，保留关键帧作为历史降级契约', async () => {
      const css = await read('src/styles/base/utilities.css')
      // 底栏按钮、播放全部与详情大封面均已移除点击扩散脉冲环
      expect(css.match(/var\(--press-flash-duration, 480ms\)/g) ?? []).toHaveLength(0)
      expect(css).toMatch(
        /\.pb-btn\.is-flash-a::after,[\s\S]*?\.pb-btn\.is-flash-b::after\s*\{[^}]*animation:\s*none/
      )
      expect(css).not.toMatch(/animation:\s*pb-ring-[ab]\s+/)
      expect(css).not.toMatch(/\.play-all-pill\.is-flash-[ab]::after\s*\{[^}]*animation/s)
      expect(css).not.toMatch(/box-shadow:\s*0 0 0 18px/)
      expect(css).toMatch(
        /@keyframes pb-ring-a[\s\S]*?100%\s*\{[^}]*box-shadow:\s*0 0 0 var\(--press-flash-ring-size, 18px\)/
      )
      expect(css).toMatch(
        /@keyframes pb-ring-b[\s\S]*?100%\s*\{[^}]*box-shadow:\s*0 0 0 var\(--press-flash-ring-size, 18px\)/
      )
    })

    it('现有调用点均接入 flashStyle，参数可落到各自控件；详情大封面改用无环反馈', async () => {
      const callers = [
        'src/components/PlayerBar.tsx',
        'src/components/player/PlaybackControls.tsx',
        'src/components/player/VolumeControl.tsx',
        'src/components/PlayAllButton.tsx',
      ]
      for (const file of callers) {
        const source = await read(file)
        expect(source, file).toContain('flashStyle')
      }
      const coverPlayButton = await read('src/components/player/CoverPlayButton.tsx')
      expect(coverPlayButton).not.toContain('flashStyle')
      expect(coverPlayButton).not.toContain('usePressFlash')
    })
  })
})
