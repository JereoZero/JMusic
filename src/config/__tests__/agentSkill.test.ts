import { describe, expect, it } from 'vitest'
import { APP_CONFIG } from '../index'
import { IS_PRO_EDITION } from '../edition'
import { buildAgentSkillText } from '../agentSkill'

describe('buildAgentSkillText', () => {
  it('把 macOS 完整路径写入顶部说明与全部命令示例', () => {
    const cliPath = '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli'
    const skill = buildAgentSkillText(cliPath)

    expect(skill).toContain(`完整路径：\`${cliPath}\``)
    expect(skill).toContain(`\`${cliPath} help\``)
    expect(skill).toContain(`\`${cliPath} play artist <歌手>\``)
    expect(skill).toContain(`\`${cliPath} mode set <list|loop|shuffle|hot>\``)
    expect(skill).toContain(
      `\`${cliPath} view <liked|history|local|albums|artists|playlists|hidden|settings>\``
    )
    expect(skill).toContain('首次调用必须使用上方给出的完整路径')
    expect(skill).not.toMatch(/`jlocal-cli /)
  })

  it('写入当前版本、构建差异与最新界面功能概览，不保留旧 1.8 口径', () => {
    const skill = buildAgentSkillText('/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli')

    expect(skill).toContain(
      `当前是 JlocalMusic ${APP_CONFIG.version}（${IS_PRO_EDITION ? 'Pro 版' : '普通版'}）`
    )
    expect(skill).not.toContain('当前是 1.8 版本')
    expect(skill).toContain('详情页的封面、信息头和左侧列表均支持右键菜单')
    expect(skill).toContain('不含前移 / 后移一位')
    expect(skill).toContain('冷启动默认直接进入 Mini')
    expect(skill).toContain('专辑封面已按统一规则去重共享缓存')
    if (IS_PRO_EDITION) {
      expect(skill).toContain('WMA / APE / TAK / MPC / WV / TTA 扩展格式回退')
      expect(skill).toContain('Pro 扩展格式运行时开关')
      expect(skill).toContain('MKA 实验性容器')
      expect(skill).toContain('AC-3 / E-AC-3 / DTS / DTS-HD 裸流')
      expect(skill).toContain('Pro 扩展格式')
      expect(skill).toContain('Mac 液态玻璃整屏主题')
    } else {
      expect(skill).toContain('不提供 Agent 页面与液态玻璃相关入口')
      expect(skill).toContain('普通版设置页不显示 Agent 页签')
    }
  })

  it('明确歌词界面与全屏歌词界面的命名边界与回复示例', () => {
    const skill = buildAgentSkillText('/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli')
    expect(skill).toContain('## 界面命名（必须遵守）')
    expect(skill).toContain('**歌词界面**：普通歌词页')
    expect(skill).toContain('**全屏歌词界面**：覆盖整个窗口的沉浸歌词层')
    expect(skill).toContain('「歌词界面已打开」')
    expect(skill).toContain('「全屏歌词界面已打开，样式 2」')
    expect(skill).toContain('禁止把普通歌词页说成')
    // 不再保留「普通模式作用于全屏歌词」这种误导描述
    expect(skill).not.toContain('普通模式作用于全屏歌词')
    expect(skill).toContain('打开 / 关闭「歌词界面」')
    expect(skill).toContain(
      `打开「全屏歌词界面」并切到样式 ${IS_PRO_EDITION ? '1 / 2 / 3 / 4 / 6 / 7' : '1 / 2 / 3 / 6'}`
    )
  })

  it('Windows 路径含空格 / 反斜杠时命令自动加双引号', () => {
    const cliPath = 'C:\\Users\\Jerry Zero\\AppData\\Local\\JlocalMusic\\jlocal-cli.exe'
    const skill = buildAgentSkillText(cliPath)
    const quoted = `"${cliPath}"`

    expect(skill).toContain(`完整路径：\`${cliPath}\``)
    expect(skill).toContain(`\`${quoted} help\``)
    expect(skill).toContain(`\`${quoted} play artist <歌手>\``)
    expect(skill).not.toMatch(/`jlocal-cli /)
  })

  it('未解析到路径时回落为 jlocal-cli 并提示不要绕过', () => {
    const skill = buildAgentSkillText(undefined)

    expect(skill).toContain('当前未解析到 `jlocal-cli` 完整路径')
    expect(skill).toContain('`jlocal-cli help`')
    expect(skill).toContain('不要自行读取源码')
  })

  it('包含当前歌曲喜欢 / 隐藏 / 加入歌单白名单，并明确禁止删除本地文件与歌单', () => {
    const skill = buildAgentSkillText('/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli')
    const cliPath = '/Applications/JlocalMusic.app/Contents/MacOS/jlocal-cli'

    expect(skill).toContain(`\`${cliPath} current like\``)
    expect(skill).toContain(`\`${cliPath} current unlike\``)
    expect(skill).toContain(`\`${cliPath} current hide\``)
    expect(skill).toContain(`\`${cliPath} current unhide\``)
    expect(skill).toContain(`\`${cliPath} current add <歌单ID或名称>\``)
    expect(skill).toContain('禁止直接操作本地歌曲文件')
    expect(skill).toContain('禁止创建、重命名、删除、排序、清空或复制歌单')
    expect(skill).toContain('当前歌曲操作')
  })
})
