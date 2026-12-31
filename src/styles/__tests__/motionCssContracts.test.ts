// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { readSource } from '../../test/readSource'
import {
  STATIC_CONTRACT_ALLOWLIST,
  validateStaticContractAllowlist,
} from '../../test/staticContractAllowlist'

/** 读取指定 CSS 规则块（支持 keyframes 的嵌套花括号）；找不到直接抛错。 */
function cssBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`${escaped}\\s*\\{`).exec(css)
  if (!match) throw new Error(`未找到 CSS 块: ${selector}`)
  const open = css.indexOf('{', match.index)
  let depth = 0
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    if (css[index] === '}') {
      depth -= 1
      if (depth === 0) return css.slice(open + 1, index)
    }
  }
  throw new Error(`CSS 块未闭合: ${selector}`)
}

function reducedMotionTail(css: string): string {
  return css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
}

describe('1B 集中动效 CSS 契约（node）', () => {
  beforeAll(() => {
    expect(validateStaticContractAllowlist(STATIC_CONTRACT_ALLOWLIST)).toEqual([])
  })

  it('保留拖入遮罩 CSS 动画/降级契约与 App 常挂载接线', async () => {
    const [css, app, overlay] = await Promise.all([
      readSource('src/styles/base/animations.css'),
      readSource('src/App.tsx'),
      readSource('src/components/DropImportOverlay.tsx'),
    ])

    expect(cssBlock(css, '.drop-import-overlay')).toMatch(
      /animation:\s*drop-import-overlay-in 150ms ease-out both;/
    )
    expect(cssBlock(css, '.drop-import-overlay .drop-import-overlay-card')).toMatch(
      /animation:\s*drop-import-card-in 160ms var\(--md-ease-gravity\) both;/
    )
    expect(cssBlock(css, ".drop-import-overlay[data-state='closing']")).toMatch(
      /animation:\s*drop-import-overlay-out 120ms ease-in both;/
    )
    expect(
      cssBlock(css, ".drop-import-overlay[data-state='closing'] .drop-import-overlay-card")
    ).toMatch(/animation:\s*drop-import-card-out 120ms ease-in both;/)
    expect(css).toMatch(
      /html\.low-performance \.drop-import-overlay,\s*html\.low-performance \.drop-import-overlay \.drop-import-overlay-card\s*\{[\s\S]*?animation:\s*none;/
    )
    expect(reducedMotionTail(css)).toMatch(
      /\.drop-import-overlay,\s*\.drop-import-overlay-card,[\s\S]*?animation:\s*none !important;/
    )

    expect(app).toMatch(/<DropImportOverlay active=\{osDragActive\} \/>/)
    expect(app).not.toMatch(/osDragActive && \(/)
    expect(overlay).toMatch(/DROP_OVERLAY_EXIT_MS = 120/)
  })

  it('保留列表/封面网格移除 CSS 契约与原生 Mini 无 opacity 守卫', async () => {
    const css = await readSource('src/styles/base/animations.css')

    expect(css).toMatch(/@keyframes song-row-remove-out\s*\{/)
    expect(cssBlock(css, '.song-row-remove-ghost-inner')).toMatch(
      /animation:\s*song-row-remove-out 170ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
    )
    expect(css).toMatch(/@keyframes grid-card-remove-out\s*\{/)
    expect(cssBlock(css, '.grid-card-remove-ghost-inner')).toMatch(
      /animation:\s*grid-card-remove-out 170ms cubic-bezier\(0\.4, 0, 1, 1\) both;/
    )
    for (const selector of [
      '@keyframes native-mini-shell-out',
      '.native-mini-shell-out',
      '@keyframes native-normal-mode-enter',
      '.mode-enter-native',
    ]) {
      expect(cssBlock(css, selector)).not.toMatch(/opacity/)
    }
    expect(css).toMatch(
      /html\.low-performance \.song-row-remove-ghost-inner,\s*html\.low-performance \.grid-card-remove-ghost-inner\s*\{[\s\S]*?animation:\s*none;/
    )
    expect(reducedMotionTail(css)).toMatch(
      /\.song-row-remove-ghost-inner,\s*\.grid-card-remove-ghost-inner,[\s\S]*?animation:\s*none !important;/
    )
  })

  it('保留设置页卡片 content-visibility 性能契约', async () => {
    const css = await readSource('src/styles/settings.css')
    const card = cssBlock(css, '.setting-card')
    expect(card).toMatch(/content-visibility:\s*auto;/)
    expect(card).toMatch(/contain-intrinsic-size:\s*auto 350px;/)
  })

  it('保留清空控件/播放模式/缩放环微状态契约', async () => {
    const [css, entityDetail, playlistDetail, queueFilter, uiScale] = await Promise.all([
      readSource('src/styles/base/animations.css'),
      readSource('src/components/albums/EntityDetail.tsx'),
      readSource('src/components/playlist/PlaylistDetail.tsx'),
      readSource('src/components/player/QueueFilterBar.tsx'),
      readSource('src/components/settings/UiScaleSection.tsx'),
    ])

    expect(css).toMatch(/@keyframes clear-control-in\s*\{/)
    expect(css).toMatch(/@keyframes clear-control-out\s*\{/)
    expect(cssBlock(css, '.clear-control-pop')).toMatch(
      /animation:\s*clear-control-in 150ms var\(--md-ease-gravity\) both;/
    )
    expect(cssBlock(css, ".clear-control-pop[data-state='closing']")).toMatch(
      /animation:\s*clear-control-out 120ms ease-in both;[\s\S]*?pointer-events:\s*none;/
    )
    expect(css).toMatch(/@keyframes play-mode-icon-in\s*\{/)
    expect(cssBlock(css, '.play-mode-icon-layer')).toMatch(
      /animation:\s*play-mode-icon-in 180ms var\(--md-ease-gravity\) both;/
    )
    expect(css).toMatch(
      /html\.low-performance \.clear-control-pop,\s*html\.low-performance \.play-mode-icon-layer\s*\{[\s\S]*?animation:\s*none;/
    )
    expect(reducedMotionTail(css)).toMatch(
      /\.clear-control-pop,\s*\.play-mode-icon-layer,[\s\S]*?animation:\s*none !important;/
    )

    for (const source of [entityDetail, playlistDetail]) {
      expect(source).toMatch(/useOverlayPresence\(/)
      expect(source).toMatch(/data-state=\{clearPresence\.leaving \? 'closing' : 'open'\}/)
      expect(source).toMatch(/clear-control-pop/)
    }
    expect(queueFilter).toMatch(/focus:border-white\/25/)
    expect(uiScale).toContain('ring-offset-2 ring-offset-[var(--surface-1)]')
  })

  it('保留骨架交叉淡入 CSS/常量/守卫与 AlbumsGridPane 接线', async () => {
    const [css, hook, songList, albumsPane] = await Promise.all([
      readSource('src/styles/base/animations.css'),
      readSource('src/hooks/useSkeletonCrossfade.ts'),
      readSource('src/components/SongList.tsx'),
      readSource('src/views/albums/AlbumsGridPane.tsx'),
    ])

    expect(css).toMatch(/@keyframes skeleton-overlay-out\s*\{/)
    expect(css).toMatch(/@keyframes skeleton-content-in\s*\{/)
    const overlay = cssBlock(css, '.skeleton-crossfade-overlay')
    expect(overlay).toMatch(/position:\s*absolute;/)
    expect(overlay).toMatch(/pointer-events:\s*none;/)
    expect(overlay).toMatch(/animation:\s*skeleton-overlay-out 160ms ease-out both;/)
    expect(cssBlock(css, '.skeleton-crossfade-in')).toMatch(
      /animation:\s*skeleton-content-in 160ms ease-out both;/
    )
    expect(css).toMatch(
      /html\.low-performance \.skeleton-crossfade-overlay,\s*html\.low-performance \.skeleton-crossfade-in\s*\{[\s\S]*?animation:\s*none;/
    )
    expect(reducedMotionTail(css)).toMatch(
      /\.skeleton-crossfade-overlay,\s*\.skeleton-crossfade-in,[\s\S]*?animation:\s*none !important;/
    )

    expect(hook).toMatch(/export const SKELETON_CROSSFADE_MS = 160/)
    expect(hook).toMatch(/SKELETON_CROSSFADE_FALLBACK_MS = 600/)
    expect(songList).toMatch(/event\.animationName === 'skeleton-overlay-out'/)

    expect(albumsPane).toMatch(
      /useSkeletonCrossfade\(\s*showGridSkeleton,\s*currentGridItems\.length > 0\s*\)/
    )
    expect(albumsPane).toMatch(/gridSkeletonLeaving && 'skeleton-crossfade-in'/)
    expect(albumsPane).toMatch(/event\.animationName === 'skeleton-overlay-out'/)
    expect(albumsPane).toMatch(
      /gridSkeletonLeaving && \([\s\S]*?className="skeleton-crossfade-overlay"[\s\S]*?<GridSkeleton \/>/
    )
  })
})
