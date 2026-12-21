import { describe, expect, it } from 'vitest'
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
})
