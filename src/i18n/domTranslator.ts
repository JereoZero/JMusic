import { useLanguageStore, type Language } from '../stores/languageStore'
import { translateUiText } from './translations'

const TRANSLATED_ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'aria-description'] as const
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE'])

const originalTexts = new Map<Text, string>()
const originalAttrs = new Map<Element, Map<string, string>>()

let observer: MutationObserver | null = null
let unsubscribe: (() => void) | null = null
let applying = false
let currentLanguage: Language = 'zh'

function shouldSkipElement(el: Element | null): boolean {
  let node: Element | null = el
  while (node && node !== document.documentElement) {
    if (node.hasAttribute('data-i18n-ignore')) return true
    if (SKIP_TAGS.has(node.tagName)) return true
    node = node.parentElement
  }
  return false
}

function translateTextNode(node: Text, lang: Language): void {
  if (!node.isConnected || lang !== 'en') return
  if (shouldSkipElement(node.parentElement)) return
  const current = node.nodeValue ?? ''
  if (!/[\u4e00-\u9fff]/.test(current)) return
  const next = translateUiText(current)
  if (next === current) return
  originalTexts.set(node, current)
  node.nodeValue = next
}

function translateAttr(el: Element, attr: string, lang: Language): void {
  if (!el.isConnected || lang !== 'en') return
  if (shouldSkipElement(el)) return
  const current = el.getAttribute(attr)
  if (!current || !/[\u4e00-\u9fff]/.test(current)) return
  const next = translateUiText(current)
  if (next === current) return
  let map = originalAttrs.get(el)
  if (!map) {
    map = new Map<string, string>()
    originalAttrs.set(el, map)
  }
  map.set(attr, current)
  el.setAttribute(attr, next)
}

function translateElementTree(root: Element, lang: Language): void {
  if (shouldSkipElement(root)) return
  for (const attr of TRANSLATED_ATTRS) translateAttr(root, attr, lang)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    translateTextNode(node as Text, lang)
    node = walker.nextNode()
  }
  const all = root.querySelectorAll('*')
  for (const el of all) {
    if (shouldSkipElement(el)) continue
    for (const attr of TRANSLATED_ATTRS) translateAttr(el, attr, lang)
  }
}

function translateAddedNode(node: Node, lang: Language): void {
  if (node.nodeType === Node.TEXT_NODE) {
    translateTextNode(node as Text, lang)
  } else if (node.nodeType === Node.ELEMENT_NODE) {
    translateElementTree(node as Element, lang)
  }
}

function restoreChinese(): void {
  for (const [node, original] of originalTexts) {
    if (node.isConnected && node.nodeValue !== original) node.nodeValue = original
  }
  for (const [el, attrs] of originalAttrs) {
    if (!el.isConnected) continue
    for (const [attr, original] of attrs) {
      if (el.getAttribute(attr) !== original) el.setAttribute(attr, original)
    }
  }
  originalTexts.clear()
  originalAttrs.clear()
}

function applyLanguage(lang: Language): void {
  if (applying) return
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
  document.documentElement.dataset.lang = lang
  if (lang === currentLanguage) return
  if (!document.body) return
  applying = true
  observer?.disconnect()
  try {
    if (lang === 'en') {
      translateElementTree(document.body, lang)
    } else {
      restoreChinese()
    }
  } finally {
    applying = false
    observer?.takeRecords()
    if (observer && document.body) {
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...TRANSLATED_ATTRS],
      })
    }
  }
  currentLanguage = lang
}

function handleMutations(records: MutationRecord[]): void {
  const lang = useLanguageStore.getState().language
  if (applying || lang !== 'en') return
  applying = true
  try {
    for (const record of records) {
      if (record.type === 'characterData') {
        if (record.target.nodeType === Node.TEXT_NODE) {
          translateTextNode(record.target as Text, lang)
        }
      } else if (record.type === 'attributes') {
        if (record.target.nodeType === Node.ELEMENT_NODE && record.attributeName) {
          translateAttr(record.target as Element, record.attributeName, lang)
        }
      } else if (record.type === 'childList') {
        for (const node of record.addedNodes) translateAddedNode(node, lang)
      }
    }
  } finally {
    applying = false
    observer?.takeRecords()
  }
}

/**
 * 在应用入口调用一次：英文模式启用时通过 MutationObserver 将新增/更新的
 * React 文本与无障碍属性翻译为英文，切回中文时恢复原文。用户输入、歌曲名、
 * 歌词正文等不在词典中的文本不会被改动。
 */
export function initDomTranslation(): () => void {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => {}
  }
  if (observer) return () => {}

  observer = new MutationObserver(handleMutations)
  const lang = useLanguageStore.getState().language
  currentLanguage = 'zh'
  applyLanguage(lang)
  if (document.body) {
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATED_ATTRS],
    })
  }
  unsubscribe = useLanguageStore.subscribe((state) => {
    applyLanguage(state.language)
  })

  return () => {
    unsubscribe?.()
    unsubscribe = null
    observer?.disconnect()
    observer = null
    restoreChinese()
  }
}
