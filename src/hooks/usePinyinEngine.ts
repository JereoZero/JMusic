import { useSyncExternalStore } from 'react'
import { getPinyinEngineVersion, subscribePinyinEngine } from '../utils/pinyinMatch'

/**
 * 订阅按需加载的拼音词典版本。
 *
 * 词典加载完成后版本号递增，组件把返回值放进搜索结果的 useMemo 依赖即可自动重算；
 * 词典未就绪时搜索保持原文 / 英文子串降级，不阻塞输入。
 */
export function usePinyinEngine(): number {
  return useSyncExternalStore(subscribePinyinEngine, getPinyinEngineVersion, getPinyinEngineVersion)
}
