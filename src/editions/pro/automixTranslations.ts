/** Pro 版 AutoMix 设置卡片与操作日志的英文翻译。 */
export const AUTOMIX_EN_TEXT: Record<string, string> = {
  'AutoMix 自动混音': 'AutoMix',
  '切歌时让当前歌曲与下一首重叠过渡。选择一档混音方式，或关闭恢复普通换歌。':
    'Overlap the current song with the next one on track change. Pick a mix style, or turn it off for normal transitions.',
  过渡方式: 'Transition style',
  '仅在切歌时生效；手动点上一首 / 下一首仍按原有方式切换':
    'Applies to automatic track changes; manual Previous / Next keeps the existing behavior',
  'AutoMix 过渡方式': 'AutoMix transition style',
  柔滑渐变: 'Smooth blend',
  节拍融合: 'Beat match',
  滤波冲切: 'Filter drop',
  '约 8 秒等功率长交叉：当前歌曲逐渐淡出，下一首从有效起点缓缓叠入，不改变速度与音高。':
    'An 8-second equal-power blend: the current song fades out while the next fades in from its first audible point, without changing tempo or pitch.',
  '约 8 秒重叠': '~8s overlap',
  等功率曲线: 'Equal-power curve',
  保持原速: 'Original tempo',
  '分析两首歌的 BPM 与节拍，在拍点处进入下一首并在 ±6% 内匹配速度，重叠结束后平滑恢复原速。':
    'Analyzes BPM and beats of both songs, enters the next track on a beat, matches tempo within ±6%, then smoothly returns to the original speed.',
  'BPM 匹配': 'BPM match',
  拍点切入: 'On-beat entry',
  重叠后回速: 'Tempo recovery',
  '当前歌曲尾段先用低通滤波收紧，再在下一首的强起拍处打开滤波并快速交接旧歌，切换感更鲜明。':
    'Tightens the outgoing song with a low-pass sweep, then opens the filter on the next song’s strong downbeat and hands over quickly for a more dramatic cut.',
  低通扫频: 'Low-pass sweep',
  强起拍切入: 'Strong downbeat entry',
  快速交接: 'Quick handoff',
  'AutoMix 设置已保存': 'AutoMix settings saved',
  '保存 AutoMix 设置失败': 'Failed to save AutoMix settings',
  '保存 AutoMix 设置': 'Save AutoMix settings',
  '修改 AutoMix 设置': 'Change AutoMix setting',
  'AutoMix 过渡切歌': 'AutoMix transition',
  'AutoMix 仅在 Pro 版提供': 'AutoMix is available in Pro only',
}
