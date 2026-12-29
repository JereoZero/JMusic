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
    expect(UPDATE_PROMPT).toContain('默认只建议升级本机已经安装')
    expect(UPDATE_PROMPT).toContain('最新有匹配安装包的版本')
    expect(UPDATE_PROMPT).toContain('不要默认把三个都装上')
  })

  it('要求先确认本机系统与架构，并区分 Intel 与 Apple Silicon', () => {
    expect(UPDATE_PROMPT).toContain('先确认当前电脑的操作系统和真实 CPU 架构')
    expect(UPDATE_PROMPT).toContain('Windows：确认是 x64 还是 arm64')
    expect(UPDATE_PROMPT).toContain('macOS：确认是 Intel（x64）还是 Apple Silicon（arm64）')
    expect(UPDATE_PROMPT).toContain(
      '所有 M 系列 Mac（包括 MacBook Air、MacBook Pro、MacBook Neo 等）都按 Apple Silicon / arm64 处理'
    )
    expect(UPDATE_PROMPT).toContain('标注为 universal 通用包')
    expect(UPDATE_PROMPT).toContain('以系统真实硬件信息为准')
  })

  it('要求核对实际 Release 资产，找出最新有匹配安装包的版本而不是假设最新版本有包', () => {
    expect(UPDATE_PROMPT).toContain('必须逐个版本核对 Release 的实际资产（assets）清单')
    expect(UPDATE_PROMPT).toContain('最新版本可能只是版本号或 Release 说明变了，并没有上传安装包')
    expect(UPDATE_PROMPT).toContain(
      '分别找出：① 仓库当前最新版本；② 三个产品各自“最新有匹配安装包的版本”'
    )
    expect(UPDATE_PROMPT).toContain('这两个版本可能不是同一个')
    expect(UPDATE_PROMPT).toContain('暂无匹配当前系统的安装包')
    expect(UPDATE_PROMPT).toContain('不能把仅有版本号、没有对应安装包的版本当成可更新版本')
    expect(UPDATE_PROMPT).toContain('当前不需要更新')
    expect(UPDATE_PROMPT).toContain('汇报后明确问我：是否要更新')
    expect(UPDATE_PROMPT).toContain('不要猜测下载链接')
  })

  it('要求下载前确认安装方式，并区分一键安装与手动安装', () => {
    expect(UPDATE_PROMPT).toContain('方案 A（推荐）：一键下载并安装')
    expect(UPDATE_PROMPT).toContain('方案 B：只下载，我手动安装')
    expect(UPDATE_PROMPT).toContain('不得把粘贴这段提示词当作同意自动安装')
    expect(UPDATE_PROMPT).toContain('下载完成后绝对不要自行运行安装包')
    expect(UPDATE_PROMPT).toContain('在我明确选择产品和安装方式之前，不要下载任何文件')
    expect(UPDATE_PROMPT).toContain('再次确认我是否接受更新到该版本')
  })

  it('强调按产品线匹配、保留数据与不绕过系统安全提示', () => {
    expect(UPDATE_PROMPT).toContain('严禁把三个版本的安装包互相混用')
    expect(UPDATE_PROMPT).toContain(
      '不得删除、清空、覆盖或迁移我的曲库、JlocalData、数据库、歌单、设置和用户文件'
    )
    expect(UPDATE_PROMPT).toContain('“目标版本 + 产品线 + 当前操作系统 + 当前 CPU 架构”四项都匹配')
    expect(UPDATE_PROMPT).toContain('UAC、SmartScreen、Gatekeeper')
    expect(UPDATE_PROMPT).toContain('不要绕过系统安全机制')
    expect(UPDATE_PROMPT).toContain('SHA-256')
  })
})
