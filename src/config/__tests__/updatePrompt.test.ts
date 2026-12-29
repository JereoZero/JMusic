import { describe, expect, it } from 'vitest'
import { APP_CONFIG } from '../index'
import { UPDATE_PROMPT } from '../updatePrompt'

describe('updatePrompt', () => {
  it('写入官方仓库与三个产品说明，并说明可以同时安装使用', () => {
    expect(UPDATE_PROMPT).toContain(APP_CONFIG.repository)
    expect(UPDATE_PROMPT).toContain('JlocalMusic 标准版（普通版）')
    expect(UPDATE_PROMPT).toContain('JlocalMusic Pro (Beta)')
    expect(UPDATE_PROMPT).toContain('Aura (Beta)')
    expect(UPDATE_PROMPT).toContain('三个产品可以同时安装、同时使用')
    expect(UPDATE_PROMPT).toContain('默认只升级本机已经安装且有新版本的产品')
    expect(UPDATE_PROMPT).toContain('不要默认把三个都装上')
  })

  it('要求下载前确认安装方式，并区分一键安装与手动安装', () => {
    expect(UPDATE_PROMPT).toContain('方案 A（推荐）：一键下载并安装')
    expect(UPDATE_PROMPT).toContain('方案 B：只下载，我手动安装')
    expect(UPDATE_PROMPT).toContain('不得把粘贴这段提示词当作同意自动安装')
    expect(UPDATE_PROMPT).toContain('下载完成后绝对不要自行运行安装包')
    expect(UPDATE_PROMPT).toContain('在我明确选择产品和安装方式之前，不要下载任何文件')
  })

  it('强调按产品线匹配、保留数据与不绕过系统安全提示', () => {
    expect(UPDATE_PROMPT).toContain('严禁把三个版本的安装包互相混用')
    expect(UPDATE_PROMPT).toContain(
      '不得删除、清空、覆盖或迁移我的曲库、JlocalData、数据库、歌单、设置和用户文件'
    )
    expect(UPDATE_PROMPT).toContain('UAC、SmartScreen、Gatekeeper')
    expect(UPDATE_PROMPT).toContain('不要绕过系统安全机制')
    expect(UPDATE_PROMPT).toContain('SHA-256')
  })
})
