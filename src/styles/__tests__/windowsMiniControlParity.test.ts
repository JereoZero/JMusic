import { describe, it, expect } from 'vitest'

async function readText(relativePath: string): Promise<string> {
  // @ts-expect-error -- 项目未安装 @types/node；vitest 运行在 Node 环境，可直接读取源码做静态契约断言
  const fs = await import(/* @vite-ignore */ 'node:fs')
  const cwd = (globalThis as unknown as { process: { cwd: () => string } }).process.cwd()
  return fs.readFileSync(`${cwd}/${relativePath}`, 'utf8') as string
}

describe('Windows Mini 控制键与歌词 6 / Mac 原生 Mini 配方契约', () => {
  it('玻璃图标单层投影加强对比，控制键保留薄白回退并叠加液态玻璃折射分支', async () => {
    const css = await readText('src/styles/base/base.css')
    const lyricsCss = await readText('src/styles/lyrics/apple-css.css')
    expect(css).toContain('[data-mini-hover-layer] .mini-control-icon-glass {')
    expect(css).toContain('filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.42));')
    expect(css).toContain('[data-mini-hover-layer] .mini-control-icon {')
    expect(css).toContain('filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.38));')
    // 旧的双层黑影不得回流；薄白玻璃 token 保留给歌词 6 播控与不支持折射滤镜时的回退
    expect(css).not.toContain('drop-shadow(0 1px 5px rgba(0, 0, 0, 0.38))')
    expect(css).toContain('--jlocal-glass-surface-bg: rgba(255, 255, 255, 0.14);')
    expect(css).toContain('--jlocal-glass-surface-border: rgba(255, 255, 255, 0.16);')
    expect(css).toContain('--jlocal-glass-surface-filter: blur(18px) saturate(150%);')
    expect(css).toContain('--jlocal-glass-surface-hover-bg: rgba(255, 255, 255, 0.22);')
    expect(css).toContain('--jlocal-glass-surface-hover-border: rgba(255, 255, 255, 0.26);')

    expect(css).toContain('[data-mini-player-root] .mini-glass-btn {')
    expect(css).toContain('border: 1px solid var(--jlocal-glass-surface-border);')
    expect(css).toContain('background: var(--jlocal-glass-surface-bg);')
    expect(css).toContain('-webkit-backdrop-filter: var(--jlocal-glass-surface-filter);')
    expect(css).toContain('backdrop-filter: var(--jlocal-glass-surface-filter);')
    expect(css).toContain('box-shadow: var(--jlocal-glass-surface-shadow);')
    expect(css).toContain('[data-mini-player-root] .mini-glass-btn:hover {')
    expect(css).toContain('background: var(--jlocal-glass-surface-hover-bg);')
    expect(css).toContain('border-color: var(--jlocal-glass-surface-hover-border);')

    // Windows 小窗液态玻璃（重做）：仅 Windows 有封面时启用按钮内封面副本折射，
    // 不再走 backdrop-filter: url()（WebView2 的 backdrop 路径不渲染 feImage 位移图）。
    expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-glass-btn-refract {')
    expect(css).toContain('backdrop-filter: none;')
    expect(css).toContain('scale: 1 !important;')
    expect(css).not.toContain('@supports (backdrop-filter: url(#jlocal-mini-lens-46))')
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract::before,'
    )
    expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-glass-copy {')
    expect(css).toContain(
      'filter: blur(0.95px) saturate(1.28) brightness(1.03) url(#jlocal-mini-lens-36);'
    )
    expect(css).toContain(
      'filter: blur(0.95px) saturate(1.28) brightness(1.03) url(#jlocal-mini-lens-38);'
    )
    expect(css).toContain(
      'filter: blur(0.95px) saturate(1.28) brightness(1.03) url(#jlocal-mini-lens-46);'
    )
    expect(css).toContain('clip-path: circle(23px at 50% 50%);')
    // 中间渐变层：0.74px 模糊 + 宽羽化遮罩，把 0.95px 内芯平滑接到 0.16px 通透外圈
    expect(css).toContain('.mini-glass-copy-mid.mini-glass-copy-36 {')
    expect(css).toContain('.mini-glass-copy-mid.mini-glass-copy-38 {')
    expect(css).toContain('.mini-glass-copy-mid.mini-glass-copy-46 {')
    expect(css, 'mid 36 filter').toContain(
      'filter: blur(0.74px) saturate(1.23) brightness(1.035) url(#jlocal-mini-lens-36);'
    )
    expect(css).toContain(
      'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 3px, #000 11px);'
    )
    expect(css).toContain(
      'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 3.2px, #000 11.5px);'
    )
    expect(css).toContain(
      'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 4px, #000 14px);'
    )
    // 外圈折射环：0.16px 低模糊 + 不提亮，只保留轻微增饱和，让边缘通透无雾感；羽化仍提前到 6.5/7/8px 与中间层交叠
    expect(css, 'rim 36 filter').toContain(
      'filter: blur(0.16px) saturate(1.06) brightness(1) url(#jlocal-mini-lens-36);'
    )
    expect(css).toContain(
      'filter: blur(0.16px) saturate(1.06) brightness(1) url(#jlocal-mini-lens-38);'
    )
    expect(css).toContain(
      'filter: blur(0.16px) saturate(1.06) brightness(1) url(#jlocal-mini-lens-46);'
    )
    expect(css).toContain('.mini-glass-copy-rim.mini-glass-copy-36 {')
    expect(css).toContain('.mini-glass-copy-rim.mini-glass-copy-38 {')
    expect(css).toContain('.mini-glass-copy-rim.mini-glass-copy-46 {')
    expect(css).toContain(
      'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 6.5px, #000 14.5px);'
    )
    expect(css).toContain(
      'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 7px, #000 15.2px);'
    )
    expect(css).toContain(
      'mask-image: radial-gradient(circle at 50% 50%, transparent 0px, transparent 8px, #000 18.2px);'
    )
    expect(css).toContain('html.platform-windows [data-mini-player-root] .mini-glass-highlight {')
    expect(css).toContain('58% 34% at 36% 0%,')
    expect(css).toContain('rgba(255, 255, 255, 0.13) 0%,')
    expect(css).not.toContain('rgba(255, 255, 255, 0.22) 0%,')
    expect(css).toContain('inset 0 -1px 2px rgba(255, 255, 255, 0.045),')
    expect(css).not.toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.2),')
    // 边缘高光改成左上定向弧光：只保留外沿环形遮罩，不再用整圈 inset 白线
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-glass-highlight::before {'
    )
    expect(css).toContain('from 215deg at 50% 50%,')
    expect(css).toContain('transparent calc(100% - 2.2px),')
    expect(css).toContain('#000 calc(100% - 0.6px)')
    expect(css).toContain(
      'html.platform-windows [data-mini-player-root] .mini-glass-btn-refract:hover .mini-glass-highlight {'
    )
    // 歌词 6 播放/退出键继续消费薄白玻璃 token，不跟着小窗控制键透明化/折射
    expect(lyricsCss).toContain('border: 1px solid var(--jlocal-glass-surface-border);')
    expect(lyricsCss).toContain('background: var(--jlocal-glass-surface-bg);')
    expect(lyricsCss).toContain('backdrop-filter: var(--jlocal-glass-surface-filter);')
  })

  it('上一首/下一首均为裸双三角，模式与喜欢改用玻璃圆，旧的暗色圆与上一首玻璃圆已移除', async () => {
    const css = await readText('src/styles/base/base.css')
    // 模式/喜欢复用与播放/退出相同的 .mini-glass-btn 亮玻璃圆
    expect(css).not.toContain('[data-mini-player-root] .mini-aux-btn {')
    expect(css).not.toContain('background: rgba(0, 0, 0, 0.16);')
    // 上一首不再叠常驻玻璃圆：跳过键统一透明底
    expect(css).not.toContain('[data-mini-player-root] .mini-skip-btn.mini-glass-btn {')
    expect(css).toContain('[data-mini-player-root] .mini-skip-btn {')
    expect(css).toContain('background: transparent;')
    expect(css).toContain('color: rgba(255, 255, 255, 0.84);')

    // 跳过滚动从 22px 硬裁切改为 30px 渐隐窗（左右各 4px 羽化 + 26px 行程），避免边缘竖线
    expect(css).toContain('width: 30px;')
    expect(css).toContain('margin: 0 -4px;')
    expect(css).toContain(
      '-webkit-mask-image: linear-gradient(90deg, transparent 0, #000 4px, #000 26px, transparent 30px);'
    )
    expect(css).toContain(
      'mask-image: linear-gradient(90deg, transparent 0, #000 4px, #000 26px, transparent 30px);'
    )
    expect(css).toContain('translateX(26px)')
    expect(css).toContain('translateX(-26px)')
    expect(css).not.toContain('translateX(115%)')
    expect(css).not.toContain('translateX(-115%)')
  })

  it('上一首 / 下一首点击按方向滚动，播放与退出复用歌词 6 的形变和 Q 弹', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('@keyframes mini-skip-next-out-a')
    expect(css).toContain('@keyframes mini-skip-next-out-b')
    expect(css).toContain('@keyframes mini-skip-next-in-a')
    expect(css).toContain('@keyframes mini-skip-next-in-b')
    expect(css).toContain('@keyframes mini-skip-prev-out-a')
    expect(css).toContain('@keyframes mini-skip-prev-in-b')
    expect(css).toContain(
      'animation: mini-skip-next-out-a 360ms cubic-bezier(0.32, 0.72, 0, 1) both;'
    )
    expect(css).toContain(
      'animation: mini-skip-prev-in-b 360ms cubic-bezier(0.32, 0.72, 0, 1) both;'
    )

    expect(css).toContain('[data-mini-player-root] .mini-play-glyph {')
    expect(css).toContain('clip-path 320ms cubic-bezier(0.32, 0.72, 0, 1),')
    expect(css).toContain(
      "[data-mini-player-root] [data-mini-control='pause'][data-playing='false'] .mini-play-glyph::before {"
    )
    expect(css).toContain(
      "[data-mini-player-root] [data-mini-control='pause'][data-playing='false'] .mini-play-glyph::after {"
    )
    expect(css).toContain('transform: translateX(-0.975px) scaleX(1.5333);')
    expect(css).toContain('transform: translateX(6.025px) scaleX(1.3333);')
    expect(css).toContain('@keyframes mini-play-bounce {')
    expect(css).toContain('animation: mini-play-bounce 420ms cubic-bezier(0.3, 0.7, 0.4, 1) both;')
    expect(css).toContain("[data-mini-control='return'][data-apple-pop] {")
    expect(css).not.toContain("[data-mini-control='return'][data-apple-pop] .mini-exit-icon {")
    expect(css).toContain('@keyframes mini-aux-pop {')
    expect(css).toContain('animation: mini-aux-pop 260ms cubic-bezier(0.22, 1, 0.36, 1) both;')
  })

  it('控制键缩放不被局部 transition 覆盖，模式/喜欢的点击轻弹作用到内部图标避免双层缩放', async () => {
    const css = await readText('src/styles/base/base.css')
    const utilities = await readText('src/styles/base/utilities.css')

    // 基础玻璃圆/裸图标块不得再写 transition 简写，否则会以更高特异性覆盖 .dock-hover-scale 的 scale 过渡
    const glassBlock =
      css.match(/\[data-mini-player-root\] \.mini-glass-btn \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(glassBlock).not.toContain('transition:')
    const skipBlock =
      css.match(/\[data-mini-player-root\] \.mini-skip-btn \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(skipBlock).not.toContain('transition:')

    // 不带 dock-hover-scale 的返回键保留独立过渡；带缩放的键由全局工具类提供 scale 过渡
    expect(css).toContain('[data-mini-player-root] .mini-glass-btn:not(.dock-hover-scale) {')
    expect(css).toContain('[data-mini-player-root] .mini-skip-btn:not(.dock-hover-scale) {')
    expect(utilities).toContain('scale var(--dock-leave-duration) var(--md-ease-gravity),')

    // 悬停缩放键常驻合成层，避免 WebView2 在 scale 过渡结束时撤层重栅格化导致图标亚像素跳变
    expect(css).toContain('[data-mini-player-root] [data-mini-control].dock-hover-scale {')
    expect(css).toContain('will-change: transform;')
    const dockScaleBlock =
      utilities.match(/\.dock-hover-scale,\s*\n\.dock-hover-group-scale \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(dockScaleBlock).not.toContain('will-change:')

    // mode / like 点击弹动只作用内部图标，不与按钮自身的 dock scale 叠加；返回键保留按钮级弹动
    expect(css).toContain("[data-mini-control='mode'][data-apple-pop] .mini-control-icon,")
    expect(css).toContain("[data-mini-control='like'][data-apple-pop] .mini-control-icon {")
    expect(css).not.toContain("[data-mini-control='mode'][data-apple-pop],")
    expect(css).not.toContain("[data-mini-control='like'][data-apple-pop],")
    expect(css).toContain("[data-mini-control='return'][data-apple-pop] {")

    // 减少动态效果列表中补齐返回键与内部图标
    expect(css).toContain("[data-mini-player-root] [data-mini-control='mode'] .mini-control-icon,")
    expect(css).toContain("[data-mini-player-root] [data-mini-control='like'] .mini-control-icon,")
    expect(css).toContain("[data-mini-player-root] [data-mini-control='return'],")
  })

  it('完整标题提示使用亮玻璃面板，所有平台标题投影统一保留', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('[data-mini-full-title-tip].mini-glass-panel {')
    expect(css).toContain('background: rgba(30, 30, 36, 0.3);')
    expect(css).toContain('[data-mini-full-title-tip] p {')
    expect(css).toContain('[data-mini-player-root] [data-mini-title-area] {')
    expect(css).not.toContain(
      'html.platform-windows [data-mini-player-root] [data-mini-title-area] {'
    )
    expect(css).toContain('text-shadow:')
  })

  it('Mini 窗口缩放只在右下角拖动时写入全局斜向缩放光标', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).not.toContain("html[data-mini-resize-cursor='e'],")
    expect(css).not.toContain('cursor: ew-resize !important;')
    expect(css).toContain("html[data-mini-resize-cursor='se'],")
    expect(css).toContain('cursor: nwse-resize !important;')
  })

  it('队列卡片与标题提示具备与 Mac 原生 Mini 对齐的淡入节奏', async () => {
    const css = await readText('src/styles/base/base.css')
    expect(css).toContain('@keyframes mini-queue-panel-in')
    expect(css).toContain('@keyframes mini-hint-fade-in')
    expect(css).toContain('animation: mini-queue-panel-in 200ms ease-out')
    expect(css).toContain('animation: mini-hint-fade-in 160ms ease-out')
  })
})
