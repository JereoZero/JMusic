import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { translateUiText } from '../translations'
import { initDomTranslation } from '../domTranslator'
import { useLanguageStore } from '../../stores/languageStore'

describe('English translation dictionary', () => {
  it('translates core labels and preserves whitespace', () => {
    expect(translateUiText('播放队列')).toBe('Play queue')
    expect(translateUiText(' 本地音乐 ')).toBe(' Local Music ')
    expect(translateUiText('Song title')).toBe('Song title')
  })

  it('handles dynamic counts and quoted names', () => {
    expect(translateUiText('12 首')).toBe('12 songs')
    expect(translateUiText('已将 3 首添加到歌单「通勤」')).toBe('Added 3 songs to playlist "通勤"')
    expect(translateUiText('查看歌手「梁博」')).toBe('View artist 梁博')
    expect(translateUiText('主题：模糊 · 模糊 1')).toBe('Theme: Blur · Blur 1')
    expect(translateUiText('切换歌词样式（开发中）')).toBe('Switch lyric style (In development)')
    expect(translateUiText('Agent 控制')).toBe('Agent control')
    expect(translateUiText('Agent 控制（调试中）')).toBe('Agent control (Beta)')
    expect(translateUiText('歌词 / mini / 正在播放列表')).toBe('Lyrics / mini / now-playing list')
    expect(translateUiText('当前歌曲喜欢 / 隐藏 / 加歌单')).toBe(
      'Like / hide / add current song to playlist'
    )
    expect(translateUiText('切换歌词样式 1')).toBe('Switch to lyric style 1')
    expect(
      translateUiText(
        '默认每 30 分钟检查一次文件夹变化（网络盘、外置盘与机械硬盘会自动延长间隔），新增或删除音频后刷新曲库；启动和手动刷新不受影响'
      )
    ).toBe(
      'Lightweight check every 30 min by default (longer intervals on external, mechanical, and network drives); refreshes the library when audio files are added or removed. Startup and manual refresh still work.'
    )
  })
})

describe('DOM translator', () => {
  beforeEach(() => {
    useLanguageStore.setState({ language: 'zh' })
    document.body.innerHTML = ''
    document.documentElement.lang = 'zh-CN'
    delete document.documentElement.dataset.lang
  })

  afterEach(() => {
    useLanguageStore.setState({ language: 'zh' })
    document.body.innerHTML = ''
  })

  it('translates mounted text/attributes in English mode and restores Chinese', async () => {
    const stop = initDomTranslation()
    document.body.innerHTML = `
      <nav><button aria-label="播放队列" title="播放队列">播放</button></nav>
      <p>共 12 首</p>
      <div data-i18n-ignore><button>中文</button><button>English</button></div>
    `
    useLanguageStore.setState({ language: 'en' })
    await Promise.resolve()
    expect(document.body.querySelector('button')?.textContent).toBe('Play')
    expect(document.body.querySelector('button')?.getAttribute('aria-label')).toBe('Play queue')
    expect(document.body.querySelector('p')?.textContent).toBe('12 songs')
    expect(document.body.querySelector('[data-i18n-ignore] button')?.textContent).toBe('中文')

    useLanguageStore.setState({ language: 'zh' })
    expect(document.body.querySelector('button')?.textContent).toBe('播放')
    expect(document.body.querySelector('button')?.getAttribute('aria-label')).toBe('播放队列')
    expect(document.body.querySelector('p')?.textContent).toBe('共 12 首')
    stop()
  })

  it('translates nodes inserted after English mode is active', async () => {
    const stop = initDomTranslation()
    useLanguageStore.setState({ language: 'en' })
    const p = document.createElement('p')
    p.textContent = '正在播放'
    document.body.appendChild(p)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(p.textContent).toBe('Now playing')
    stop()
    useLanguageStore.setState({ language: 'zh' })
  })
})
