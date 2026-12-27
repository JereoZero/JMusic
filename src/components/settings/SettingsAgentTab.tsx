import { useEffect, useState } from 'react'
import { Bot, Check, Copy, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import * as agentApi from '../../api/modules/agent'
import type { AgentCliInfo } from '../../api/modules/agent'
import { buildAgentSkillText, AGENT_SKILL_TITLE } from '../../config/agentSkill'
import { IS_PRO_EDITION } from '../../config/edition'
import { getOnPrimary } from '../../config/themes'
import { handleError } from '../../utils/errorHandler'
import { handleSettingsError } from './settingsError'
import { copyTextToClipboard } from '../../utils/clipboard'
import { cn } from '../../utils/cn'
import { SettingCard } from './index'
import ToggleSwitch from './ToggleSwitch'

const sectionTitleClass =
  'text-[16px] font-semibold text-white mb-4 flex items-center gap-2 tracking-[-0.01em]'
const buttonPrimaryClass = cn(
  'm3-state gravity-press-soft dock-hover-scale [--dock-hover-scale:1.05] [--dock-press-scale:0.95] flex items-center gap-2 px-5 h-10 rounded-full text-[13px] font-semibold'
)
const LYRICS_STYLE_RANGE_HYPHEN = IS_PRO_EDITION ? '1-4、6-7' : '1-3'

export default function SettingsAgentTab({ primaryColor }: { primaryColor: string }) {
  const [agentSkillCopied, setAgentSkillCopied] = useState(false)
  const [agentControlEnabled, setAgentControlEnabled] = useState(true)
  const [agentControlBusy, setAgentControlBusy] = useState(false)
  const [agentCliInfo, setAgentCliInfo] = useState<AgentCliInfo | null>(null)

  // 读取本机控制开关状态与随应用分发的 CLI 完整路径
  useEffect(() => {
    let cancelled = false
    if (typeof agentApi.getAgentControlStatus === 'function') {
      agentApi
        .getAgentControlStatus()
        .then((status) => {
          if (!cancelled) setAgentControlEnabled(Boolean(status.enabled))
        })
        .catch((error) => {
          if (!cancelled) handleError(error, '加载 Agent 控制状态')
        })
    }
    if (typeof agentApi.getAgentCliInfo === 'function') {
      agentApi
        .getAgentCliInfo()
        .then((info) => {
          if (!cancelled) setAgentCliInfo(info)
        })
        .catch((error) => {
          if (!cancelled) handleError(error, '加载 Agent CLI 路径')
        })
    }
    return () => {
      cancelled = true
    }
  }, [])

  const handleCopyAgentSkill = async () => {
    let cliPath = agentCliInfo?.path
    // 用户刚进 Agent 页就点复制时，先确保拿到完整路径，避免复制出不含路径的旧模板
    if (!cliPath && typeof agentApi.getAgentCliInfo === 'function') {
      try {
        const info = await agentApi.getAgentCliInfo()
        cliPath = info.path
        setAgentCliInfo(info)
      } catch {
        // 读取路径失败仍允许复制（回落为 jlocal-cli 命令名），不阻塞按钮
      }
    }
    const ok = await copyTextToClipboard(buildAgentSkillText(cliPath))
    if (ok) {
      setAgentSkillCopied(true)
      toast.success('Agent Skill 已复制到剪贴板')
    } else {
      toast.error('复制失败')
    }
  }

  const handleToggleAgentControl = async () => {
    if (typeof agentApi.setAgentControlEnabled !== 'function' || agentControlBusy) return
    setAgentControlBusy(true)
    try {
      const next = !agentControlEnabled
      await agentApi.setAgentControlEnabled(next)
      setAgentControlEnabled(next)
      toast.success(next ? '已开启本机 Agent 控制' : '已关闭本机 Agent 控制')
    } catch (error) {
      handleSettingsError(error, '切换 Agent 控制', '切换 Agent 控制失败')
    } finally {
      setAgentControlBusy(false)
    }
  }

  return (
    <>
      <SettingCard>
        <div className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <h3 className={cn(sectionTitleClass, 'mb-1.5')}>
                <Bot size={20} style={{ color: primaryColor }} />
                Agent 控制（调试中）
              </h3>
              <p className="text-[12px] text-zinc-500 leading-relaxed">
                复制下方 Skill 交给 AI，让 AI 通过随软件提供的{' '}
                <code className="font-mono text-[11px] text-zinc-400">jlocal-cli</code>{' '}
                在当前界面中切换页面、控制播放、歌词、mini 模式与正在播放列表。Skill 已写入本机 CLI
                完整路径，应用启动时会自动把 CLI 注册到用户 PATH；应用未启动时 CLI
                会自动唤起并等待界面就绪后再执行命令，代码层只接受固定白名单命令。
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyAgentSkill()}
              aria-label="复制 Agent Skill"
              data-agent-skill-copy
              className={cn(buttonPrimaryClass, 'shrink-0')}
              style={{
                backgroundColor: primaryColor,
                color: getOnPrimary(primaryColor),
              }}
            >
              {agentSkillCopied ? <Check size={15} /> : <Copy size={15} />}
              {agentSkillCopied ? '已复制' : '复制 Skill'}
            </button>
          </div>

          {agentCliInfo && (
            <div
              data-agent-cli-info
              className="mb-4 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-500">CLI 可执行文件</span>
                <span
                  className={cn(
                    'text-[11px]',
                    agentCliInfo.in_path ? 'text-emerald-400' : 'text-amber-400'
                  )}
                >
                  {agentCliInfo.in_path ? '已注册到 PATH' : '未注册 PATH（使用完整路径）'}
                </span>
              </div>
              <code
                data-agent-cli-path
                className="block break-all font-mono text-[11px] text-zinc-300"
              >
                {agentCliInfo.path || '未找到随应用分发的 jlocal-cli'}
              </code>
              {agentCliInfo.path_entry && (
                <p className="mt-1 break-all text-[10px] text-zinc-500">
                  PATH 入口：{agentCliInfo.path_entry}
                </p>
              )}
            </div>
          )}

          <div className="mb-4 flex items-center justify-between gap-3 rounded-[14px] border border-[color:var(--hairline)] bg-[var(--surface-0)] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-zinc-200">允许本机 Agent 控制</p>
              <p className="text-[11px] text-zinc-500 leading-relaxed mt-0.5">
                开启后仅接受代码层白名单内的 jlocal-cli 命令；关闭后所有控制请求直接拒绝。
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-zinc-500">
                {agentControlEnabled ? '已开启' : '已关闭'}
              </span>
              <ToggleSwitch
                checked={agentControlEnabled}
                onChange={() => void handleToggleAgentControl()}
                disabled={agentControlBusy}
                color={primaryColor}
                label="允许本机 Agent 控制"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            {[
              '只读查询',
              '全界面导航 / 歌手 / 专辑 / 歌单',
              '侧栏 / 队列 / 静音 / 定位',
              '自动唤起应用',
              '基础播放控制',
              '音量 / 进度控制',
              '播放模式切换',
              '歌词 / mini / 正在播放列表',
              '当前歌曲喜欢 / 隐藏 / 加歌单',
              '禁止删除与写入',
              '不触碰文件与代码',
              '代码层白名单',
            ].map((label) => (
              <span
                key={label}
                className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--hairline)] bg-[var(--surface-2)] px-3 py-1 text-[11px] text-zinc-300"
              >
                <ShieldCheck size={12} style={{ color: primaryColor }} />
                {label}
              </span>
            ))}
          </div>

          <div className="rounded-[16px] border border-[color:var(--hairline)] bg-[var(--surface-0)] p-4 max-h-[360px] overflow-y-auto">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-zinc-500">
                {AGENT_SKILL_TITLE}
              </span>
              <span className="text-[10px] text-zinc-600">SKILL.md</span>
            </div>
            <pre
              data-agent-skill-preview
              className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-zinc-300 select-text"
            >
              {buildAgentSkillText(agentCliInfo?.path)}
            </pre>
          </div>

          <p className="mt-3 text-[11px] text-zinc-600 leading-relaxed">
            {`权限范围：只允许打开 / 唤起应用（不关闭、不重启）/ 查看歌单、搜索、查看歌手与专辑 / 切换喜欢、播放历史、本地、专辑、歌手、歌单、已隐藏、设置界面 / 进入歌单、歌手或专辑详情 / 播放指定歌曲、歌单、歌手全部歌曲、整张专辑 / 播放暂停 / 切歌 / 音量与进度控制（含快进后退）/ 切换顺序、单曲循环、随机、随机热播模式 / 打开歌词界面、切换全屏歌词样式 ${LYRICS_STYLE_RANGE_HYPHEN}、开关 mini 歌词与 mini 正在播放列表 / 开关 mini 模式 / 展开或收起侧栏、开关播放队列面板、定位正在播放 / 对正在播放的单首歌曲喜欢或取消喜欢、隐藏或恢复、加入已有歌单；进入设置界面仅作展示，不能修改任何设置；删除歌单、直接操作本地歌曲文件（删除 / 移动 / 重命名等）、写入、文件访问、系统命令及其他未列出的操作均在代码层直接拒绝。`}
          </p>
        </div>
      </SettingCard>
    </>
  )
}
