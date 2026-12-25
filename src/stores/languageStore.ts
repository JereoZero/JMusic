import { create } from 'zustand'
import { readStorageString, writeStorageString } from '../utils/storage'

export type Language = 'zh' | 'en'

export const LANGUAGE_STORAGE_KEY = 'jlocal-language'

function readInitialLanguage(): Language {
  return readStorageString('local', LANGUAGE_STORAGE_KEY) === 'en' ? 'en' : 'zh'
}

interface LanguageState {
  language: Language
  setLanguage: (language: Language) => void
}

export const useLanguageStore = create<LanguageState>((set) => ({
  language: readInitialLanguage(),
  setLanguage: (language) => {
    set({ language })
    writeStorageString('local', LANGUAGE_STORAGE_KEY, language)
  },
}))

/** 非 React 代码（菜单 / toast / 测试）可直接取当前语言 */
export function getLanguage(): Language {
  return useLanguageStore.getState().language
}

export function setLanguage(language: Language): void {
  useLanguageStore.getState().setLanguage(language)
}
