import { create } from 'zustand'

export type Language = 'zh' | 'en'

export const LANGUAGE_STORAGE_KEY = 'jlocal-language'

function readInitialLanguage(): Language {
  try {
    return localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'en' ? 'en' : 'zh'
  } catch {
    return 'zh'
  }
}

interface LanguageState {
  language: Language
  setLanguage: (language: Language) => void
}

export const useLanguageStore = create<LanguageState>((set) => ({
  language: readInitialLanguage(),
  setLanguage: (language) => {
    set({ language })
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
    } catch {
      // localStorage 不可用时只在本次会话生效
    }
  },
}))

/** 非 React 代码（菜单 / toast / 测试）可直接取当前语言 */
export function getLanguage(): Language {
  return useLanguageStore.getState().language
}

export function setLanguage(language: Language): void {
  useLanguageStore.getState().setLanguage(language)
}
