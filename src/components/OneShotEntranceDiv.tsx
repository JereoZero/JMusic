import type { HTMLAttributes } from 'react'
import { cn } from '../utils/cn'
import { useOneShotEntranceAnimation } from '../hooks/useOneShotEntranceAnimation'

interface OneShotEntranceDivProps extends HTMLAttributes<HTMLDivElement> {
  entranceClassName?: string
}

/** 常驻视图内的入场容器：首次出现播放一次，Activity 恢复不重播 */
export default function OneShotEntranceDiv({
  className,
  entranceClassName = 'animate-card-in',
  ...props
}: OneShotEntranceDivProps) {
  const { ref, className: activeEntranceClassName } =
    useOneShotEntranceAnimation<HTMLDivElement>(entranceClassName)
  return <div ref={ref} className={cn(className, activeEntranceClassName)} {...props} />
}
