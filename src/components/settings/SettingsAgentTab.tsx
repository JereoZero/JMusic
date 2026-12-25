import { Bot, Copy, ShieldCheck } from 'lucide-react'
import { getOnPrimary } from '../../config/themes'
import { cn } from '../../utils/cn'
import { SettingCard } from './index'
import ToggleSwitch from './ToggleSwitch'

const sectionTitleClass =
  'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'
const buttonPrimaryClass = cn(
  'm3-state gravity-press-soft flex items-center gap-2 px-5 h-10 rounded-full text-[13px] font-semibold'
)

/**
 * Agent 设置页入口保留，但当前结构重构期功能暂时停用：
 * 不读取 Agent 后端状态、不复制 Skill、不响应开关，避免调用未注册的 Agent 命令。
 */
export default function SettingsAgentTab({ primaryColor }: { primaryColor: string }) {
  return (
    <SettingCard>
      <div className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h3 className={cn(sectionTitleClass, 'mb-1.5')}>
              <Bot size={20} style={{ color: primaryColor }} />
              Agent（开发中，暂时停用）
            </h3>
            <p className="text-[12px] text-zinc-500 leading-relaxed">
              {
                '本机 Agent 控制正在开发中，当前版本暂时停用；此页面仅保留设置入口，暂不提供复制 Skill 或控制开关。后续会在升级到 1.8 之后按大版本节奏重新评估。'
              }
            </p>
          </div>
          <button
            type="button"
            disabled
            aria-label="复制 Agent Skill（暂时停用）"
            className={cn(buttonPrimaryClass, 'flex-shrink-0 cursor-not-allowed opacity-50')}
            style={{
              backgroundColor: primaryColor,
              color: getOnPrimary(primaryColor),
            }}
          >
            <Copy size={15} />
            复制 Skill
          </button>
        </div>

        <div className="mb-4 flex items-center justify-between gap-3 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-zinc-200">允许本机 Agent 控制</p>
            <p className="text-[11px] text-zinc-500 leading-relaxed mt-0.5">
              {'当前版本暂时停用，开关不生效。'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <span className="text-[11px] text-zinc-500">已停用</span>
            <ToggleSwitch
              checked={false}
              onChange={() => {}}
              disabled
              color={primaryColor}
              label="允许本机 Agent 控制"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3">
          <ShieldCheck size={16} style={{ color: primaryColor }} />
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            {'界面入口保留；功能暂时停用，不影响现有歌单、播放与曲库数据。'}
          </p>
        </div>
      </div>
    </SettingCard>
  )
}
