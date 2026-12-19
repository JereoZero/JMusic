import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { buildMirrorCss, clearSyntheticHover, moveSyntheticHover } from '../useCursorProbe'

function rulesOf(css: string): CSSRuleList {
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
  return style.sheet!.cssRules
}

describe('buildMirrorCss', () => {
  it('把 :hover 换成 .js-hover', () => {
    const css = buildMirrorCss(rulesOf('.btn:hover { color: red; }'))
    expect(css).toContain('.btn.js-hover')
    expect(css).toContain('color: red')
    expect(css).not.toContain(':hover')
  })

  it('选择器列表里只保留含 :hover 的分支', () => {
    const css = buildMirrorCss(rulesOf('.a:hover, .b { color: red; }'))
    expect(css).toContain('.a.js-hover')
    // .b 不含 :hover，若被一起复制会变成无条件生效
    expect(css).not.toContain('.b')
  })

  it('保留后代组合器', () => {
    const css = buildMirrorCss(rulesOf('.group:hover .child { color: red; }'))
    expect(css).toContain('.group.js-hover .child')
  })

  it('保留 @media 包裹', () => {
    const css = buildMirrorCss(rulesOf('@media (hover: hover) { .x:hover { color: red; } }'))
    expect(css).toContain('@media (hover: hover)')
    expect(css).toContain('.x.js-hover')
  })

  it('不支持的 at-rule 不生成镜像', () => {
    const css = buildMirrorCss(rulesOf('@font-face { font-family: x; }'))
    expect(css).toBe('')
  })

  it('不含 :hover 的规则原样跳过', () => {
    expect(buildMirrorCss(rulesOf('.plain { color: red; }'))).toBe('')
  })
})

describe('合成 hover 链', () => {
  let outer: HTMLElement
  let inner: HTMLElement
  let events: string[]

  beforeEach(() => {
    clearSyntheticHover()
    document.body.innerHTML = '<div id="outer"><button id="inner">x</button></div>'
    outer = document.getElementById('outer')!
    inner = document.getElementById('inner')!
    events = []
    for (const type of ['pointerover', 'mouseover', 'pointerout', 'mouseout']) {
      inner.addEventListener(type, () => events.push(type))
    }
  })

  afterEach(() => {
    clearSyntheticHover()
    document.body.innerHTML = ''
  })

  it('移动到元素上：整条祖先链加 .js-hover 并派发 over', () => {
    moveSyntheticHover(inner, 10, 20)

    expect(inner.classList.contains('js-hover')).toBe(true)
    expect(outer.classList.contains('js-hover')).toBe(true)
    expect(document.body.classList.contains('js-hover')).toBe(true)
    expect(events).toContain('pointerover')
    expect(events).toContain('mouseover')
  })

  it('移到另一个元素：旧链清掉并派发 out', () => {
    moveSyntheticHover(inner, 10, 20)
    events.length = 0

    moveSyntheticHover(document.body, 10, 20)

    expect(inner.classList.contains('js-hover')).toBe(false)
    expect(outer.classList.contains('js-hover')).toBe(false)
    expect(events).toContain('pointerout')
    expect(events).toContain('mouseout')
  })

  it('目标不变只移动：不重复派发 over', () => {
    moveSyntheticHover(inner, 10, 20)
    events.length = 0

    moveSyntheticHover(inner, 12, 22)

    expect(events).not.toContain('pointerover')
    expect(inner.classList.contains('js-hover')).toBe(true)
  })

  it('移出窗口（null）：清空整条链', () => {
    moveSyntheticHover(inner, 10, 20)
    moveSyntheticHover(null, 0, 0)

    expect(inner.classList.contains('js-hover')).toBe(false)
    expect(outer.classList.contains('js-hover')).toBe(false)
    expect(document.body.classList.contains('js-hover')).toBe(false)
  })

  it('clearSyntheticHover 清理所有残留', () => {
    moveSyntheticHover(inner, 10, 20)
    clearSyntheticHover()

    expect(inner.classList.contains('js-hover')).toBe(false)
    expect(outer.classList.contains('js-hover')).toBe(false)
    expect(document.body.classList.contains('js-hover')).toBe(false)
  })
})
