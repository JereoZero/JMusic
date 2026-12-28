import { createContext, useContext } from 'react'

/**
 * 热视图常驻时由外层视图容器提供：当前视图是否处于可见（激活）状态。
 *
 * 独立渲染 / 单测未包裹 Provider 时默认 true，保持既有行为不变。
 * 虚拟列表与虚拟网格据此在隐藏期间开启缓存测量，并避免隐藏态尺寸覆盖有效视口。
 */
export const ViewActiveContext = createContext(true)

export function useViewActive(): boolean {
  return useContext(ViewActiveContext)
}
