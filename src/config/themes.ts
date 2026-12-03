import { colord } from 'colord'

export const THEMES = {
  blue: {
    id: 'blue',
    name: '蓝色',
    primary: '#00A8FF',
  },
  orange: {
    id: 'orange',
    name: '橙色',
    primary: '#f97316',
  },
  khaki: {
    id: 'khaki',
    name: '卡其色',
    primary: '#c4a35a',
  },
  grayBlue: {
    id: 'grayBlue',
    name: '雾霾蓝',
    primary: '#6b8e9f',
  },
  oliveGreen: {
    id: 'oliveGreen',
    name: '橄榄绿',
    primary: '#6b8e6b',
  },
  neonGreen: {
    id: 'neonGreen',
    name: '荧光绿',
    primary: '#2DD32A',
  },
} as const

export type ThemeId = keyof typeof THEMES
export type Theme = (typeof THEMES)[ThemeId]

export const DEFAULT_THEME_ID: ThemeId = 'blue'

/**
 * 主题色块上的前景色：亮色底用近黑、暗色底用白。
 * 平面设计偏爱整块实色，前景必须按底色亮度选，否则浅色主题会「白字糊在亮色上」。
 */
export function getOnPrimary(hex: string): string {
  return colord(hex).brightness() > 0.4 ? '#0b0b0d' : '#ffffff'
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.substring(0, 2), 16)
  const g = parseInt(clean.substring(2, 4), 16)
  const b = parseInt(clean.substring(4, 6), 16)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(0, 0, 0, ${alpha})`
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
