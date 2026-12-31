// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readSource, resolveProjectPath } from '../readSource'
import {
  validateStaticContractAllowlist,
  type StaticContractAllowlistEntry,
} from '../staticContractAllowlist'

describe('readSource 共享源码读取 helper', () => {
  it('读取仓库相对路径文本', async () => {
    await expect(readSource('package.json')).resolves.toContain('"name": "jlocal"')
    await expect(resolveProjectPath('./src/test/readSource.ts')).resolves.toContain('readSource.ts')
  })

  it.each([
    '',
    '   ',
    '/etc/passwd',
    'C:\\Windows\\win.ini',
    '../outside.txt',
    'src/../../outside.txt',
  ])('拒绝空路径、绝对路径或越界路径：%j', async (badPath) => {
    await expect(readSource(badPath)).rejects.toThrow(/readSource/)
  })

  it('校验静态契约 allowlist 的 owner、复核期限和路径', () => {
    const valid: StaticContractAllowlistEntry = {
      testFile: 'src/styles/__tests__/sample.test.ts',
      sources: ['src/styles/common.css'],
      owner: '2号（视觉2）',
      reviewBy: '2027-01-31',
      rationale: '保留关键 CSS 变量契约，1B 评估转换',
    }
    expect(validateStaticContractAllowlist([valid], new Date('2026-12-31T00:00:00Z'))).toEqual([])
    expect(
      validateStaticContractAllowlist(
        [
          {
            ...valid,
            sources: ['package.json', 'tsconfig.json', 'vite.config.ts'],
          },
        ],
        new Date('2026-12-31T00:00:00Z')
      )
    ).toEqual([])
    expect(
      validateStaticContractAllowlist(
        [{ ...valid, owner: '', reviewBy: '2026-01-01' }],
        new Date('2026-12-31T00:00:00Z')
      )
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('owner 不能为空'),
        expect.stringContaining('已超过复核期限'),
      ])
    )
    expect(
      validateStaticContractAllowlist(
        [{ ...valid, testFile: '../outside.test.ts', sources: [] }],
        new Date('2026-12-31T00:00:00Z')
      )
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('testFile 必须是仓库内'),
        expect.stringContaining('sources 不能为空'),
      ])
    )
  })
})
