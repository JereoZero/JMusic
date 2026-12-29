export type AppEdition = 'standard' | 'pro' | 'aura'

declare const __APP_EDITION__: AppEdition

/** 当前构建档位：由 Vite/Vitest 在编译期注入（.env.pro → pro，.env.aura → aura，其余默认 standard） */
export const APP_EDITION: AppEdition = __APP_EDITION__

export const IS_PRO_EDITION = APP_EDITION === 'pro'
export const IS_AURA_EDITION = APP_EDITION === 'aura'
