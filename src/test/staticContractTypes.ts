/** 静态契约测试登记项。 */
export interface StaticContractAllowlistEntry {
  /** 静态契约测试文件（仓库相对路径） */
  testFile: string
  /** 被测试读取的生产源码（仓库相对路径） */
  sources: string[]
  /** 领域负责人（如：1号（组件）、2号（视觉2）） */
  owner: string
  /** 复核期限（YYYY-MM-DD）；到期前由 owner 转换或向 9号申请续期 */
  reviewBy: string
  /** 保留该源码断言的契约理由与转换计划 */
  rationale: string
}
