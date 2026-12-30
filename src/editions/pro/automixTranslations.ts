/** Pro 版 AutoMix 设置卡片与操作日志的英文翻译。 */
export const AUTOMIX_EN_TEXT: Record<string, string> = {
  'AutoMix 自动混音': 'AutoMix',
  '切歌时让当前歌曲与下一首重叠或淡出过渡。档位名直接写时长、手法和关键频率；适合风格放在说明里，方便测试时快速对比。':
    'Overlap or fade between the current song and the next on track change. Option names state the duration, method, and key frequencies; suitable styles are listed in the description for quick test comparison.',
  过渡家族: 'Transition family',
  '按手法分组：淡出/叠合、拍点/乐句、低通扫频、直切/扫切':
    'Grouped by method: fade/blend, beat/phrase, low-pass sweep, cut/sweep cut',
  'AutoMix 过渡家族': 'AutoMix transition family',
  细分档位: 'Variant',
  '同一手法下的时长与频率细分；所有档位共用安全兜底，异常时自动收紧或回退':
    'Variants by duration and frequency within the method. Every variant shares safety fallbacks and tightens or falls back when analysis is unreliable.',
  'AutoMix 细分档位': 'AutoMix transition variant',
  '淡出/叠合': 'Fade/Blend',
  '拍点/乐句': 'Beat/Phrase',
  低通扫频: 'Low-pass sweep',
  '直切/扫切': 'Cut/Sweep cut',
  '1-1 2.4s淡出': '1-1 2.4s fade',
  '1-2 1.4s淡出': '1-2 1.4s fade',
  '1-3 0.7s淡出': '1-3 0.7s fade',
  '1-4 12s叠合': '1-4 12s blend',
  '2-1 8s拍点叠合': '2-1 8s beat blend',
  '2-2 3s拍点叠合': '2-2 3s beat blend',
  '2-3 8s乐句叠合': '2-3 8s phrase blend',
  '2-4 3s强拍叠合': '2-4 3s downbeat blend',
  '3-1 7.4s扫频→520Hz': '3-1 7.4s sweep→520Hz',
  '3-2 2.4s扫频→700Hz': '3-2 2.4s sweep→700Hz',
  '3-3 12s扫频→560Hz': '3-3 12s sweep→560Hz',
  '4-1 0.3s直切': '4-1 0.3s cut',
  '4-2 1.5s扫切→720Hz': '4-2 1.5s sweep cut→720Hz',
  '顺序淡出，不重叠：旧曲全频 2.4s 淡出到静音，下一首从 0s 原速进入；不变速、不改音高。':
    'Sequential fade, no overlap: the outgoing song fades out at full spectrum over 2.4s to silence, then the next starts at 0s at original speed; no tempo or pitch change.',
  '适合风格：抒情慢歌、流行人声、通用兜底': 'Best for: ballads, pop vocals, universal fallback',
  '2.4s 全频淡出': '2.4s full-band fade',
  '0s 重叠': '0s overlap',
  不变速: 'No tempo change',
  '顺序淡出，不重叠：旧曲全频 1.4s 淡出到静音，下一首从 0s 原速进入；不变速、不改音高。':
    'Sequential fade, no overlap: the outgoing song fades out at full spectrum over 1.4s to silence, then the next starts at 0s at original speed; no tempo or pitch change.',
  '适合风格：流行热歌、说唱、摇滚、短前奏': 'Best for: pop hits, hip-hop, rock, short intros',
  '1.4s 全频淡出': '1.4s full-band fade',
  '顺序淡出，不重叠：旧曲全频 0.7s 淡出到静音，尽量保留尾音与混响；下一首从 0s 原速进入，不变速。':
    'Sequential fade, no overlap: the outgoing song fades out at full spectrum over 0.7s to silence while preserving tail and reverb as much as possible; then the next starts at 0s at original speed; no tempo change.',
  '适合风格：古典、钢琴/吉他、现场、慢歌':
    'Best for: classical, piano/guitar, live tracks, ballads',
  '0.7s 全频淡出': '0.7s full-band fade',
  '12s 等功率叠合，拍点/乐句对齐；可锁调时 B 按 ±6% 内倍率对齐 A 拍速（变速不改音高），不足 3s 降级 2-2。':
    '12s equal-power blend aligned to beats/phrases; when tempo lock applies, B aligns to A’s beat rate within ±6% (tempo change without pitch change); falls back to 2-2 below 3s.',
  '适合风格：节奏接近的流行、电子、氛围、长时间混音':
    'Best for: similarly paced pop, electronic, ambient, long mixes',
  '12s 等功率叠合': '12s equal-power blend',
  '锁调 ±6%': 'Tempo lock ±6%',
  '不足3s降级 2-2': 'Fallback to 2-2 under 3s',
  '目标 8s 等功率叠合，不变速：A 拍点切出，B 对齐拍点进入；A 无可靠拍点回退 1-1 2.4s淡出。':
    'Target 8s equal-power blend, no tempo change: A exits on a beat and B enters on its beat; if A has no reliable beat, falls back to 1-1 2.4s fade.',
  '适合风格：节奏稳定的流行、R&B、舞曲': 'Best for: steady-tempo pop, R&B, dance',
  '目标 8s 重叠': 'Target 8s overlap',
  拍点对齐: 'Beat aligned',
  '目标 3s 等功率叠合，不变速：A 拍点切出，B 对齐拍点进入；A 无可靠拍点回退 1-2 1.4s淡出。':
    'Target 3s equal-power blend, no tempo change: A exits on a beat and B enters on its beat; if A has no reliable beat, falls back to 1-2 1.4s fade.',
  '适合风格：流行、说唱、摇滚、强节奏热歌': 'Best for: pop, hip-hop, rock, strong-rhythm hits',
  '目标 3s 重叠': 'Target 3s overlap',
  '目标 8s 等功率叠合，不变速：A 在曲尾最后四小节乐句边界起淡出，B 从乐句起点进入；不可靠回退 1-1 2.4s淡出。':
    'Target 8s equal-power blend, no tempo change: A starts fading at its last 4-bar phrase boundary and B enters at its phrase start; if unreliable, falls back to 1-1 2.4s fade.',
  '适合风格：流行、摇滚、电子、结构清晰的歌曲':
    'Best for: pop, rock, electronic, clearly structured tracks',
  '4小节乐句对齐': '4-bar phrase aligned',
  '目标 3s 等功率叠合，不变速：A 在曲尾强拍切出，B 对齐自身强拍进入；不可靠回退 1-2 1.4s淡出。':
    'Target 3s equal-power blend, no tempo change: A exits on a downbeat near the end and B enters on its own downbeat; if unreliable, falls back to 1-2 1.4s fade.',
  '适合风格：流行、说唱、摇滚、快节奏热歌': 'Best for: pop, hip-hop, rock, uptempo hits',
  小节强拍对齐: 'Bar downbeat aligned',
  '总约 7.4s：旧曲 20kHz→520Hz 扫频约 6s，再低通淡出约 1.4s（共振 0.08→0.32）；末段约 0.5s 与 B 强起拍短重叠淡入。':
    'Total ~7.4s: the outgoing song sweeps from 20kHz down to 520Hz for ~6s, then fades out while filtered for ~1.4s (resonance 0.08→0.32); the last ~0.5s overlaps and fades in B on its strong onset.',
  '适合风格：电音、舞曲、高能量、摇滚': 'Best for: electronic, dance, high-energy, rock',
  '7.4s = 6s扫频 + 1.4s淡出': '7.4s = 6s sweep + 1.4s fade-out',
  '低通终点 520Hz': 'Low-pass end 520Hz',
  '末段0.5s短重叠': '0.5s tail overlap',
  '总约 2.4s：旧曲 20kHz→700Hz 扫频约 1.6s，再低通淡出约 0.8s（共振 0.08→0.36）；末段约 0.4s 与 B 强起拍短重叠。':
    'Total ~2.4s: the outgoing song sweeps from 20kHz down to 700Hz for ~1.6s, then fades out while filtered for ~0.8s (resonance 0.08→0.36); the last ~0.4s overlaps with B on its strong onset.',
  '适合风格：流行、说唱、摇滚、快歌': 'Best for: pop, hip-hop, rock, uptempo tracks',
  '2.4s = 1.6s扫频 + 0.8s淡出': '2.4s = 1.6s sweep + 0.8s fade-out',
  '低通终点 700Hz': 'Low-pass end 700Hz',
  '末段0.4s短重叠': '0.4s tail overlap',
  '总 12s：旧曲 20kHz→560Hz 浅扫频约 9.6s（共振 0.06→0.30），再低通淡出约 2.4s；末段约 0.5s 与 B 强起拍短重叠。':
    'Total 12s: the outgoing song does a shallow sweep from 20kHz down to 560Hz for ~9.6s (resonance 0.06→0.30), then fades out while filtered for ~2.4s; the last ~0.5s overlaps with B on its strong onset.',
  '适合风格：抒情慢歌、氛围、流行、摇滚': 'Best for: ballads, ambient, pop, rock',
  '12s = 9.6s扫频 + 2.4s淡出': '12s = 9.6s sweep + 2.4s fade-out',
  '低通终点 560Hz': 'Low-pass end 560Hz',
  '拍点处 0.3s 极短等功率交叉切入 B；B 对齐拍点；A 无可靠拍点回退 1-2 1.4s淡出。':
    'A 0.3s micro equal-power crossfade cuts in B on the beat; B aligns to its beat; if A has no reliable beat, falls back to 1-2 1.4s fade.',
  '适合风格：说唱、流行、摇滚、EDM Drop': 'Best for: hip-hop, pop, rock, EDM drops',
  '0.3s 交叉': '0.3s crossfade',
  最少重叠: 'Minimal overlap',
  '拍点前总约 1.5s：旧曲 20kHz→720Hz 扫频约 1.2s（共振 0.08→0.32），再 0.3s 淡出；拍点处 B 以 0s 重叠干声切入。':
    'Total ~1.5s before the beat: the outgoing song sweeps from 20kHz down to 720Hz for ~1.2s (resonance 0.08→0.32), then fades out over 0.3s; B enters dry at 0s overlap right on the beat.',
  '适合风格：电音、舞曲、说唱、Drop 前切换':
    'Best for: electronic, dance, hip-hop, pre-drop switches',
  '1.5s = 1.2s扫频 + 0.3s淡出': '1.5s = 1.2s sweep + 0.3s fade-out',
  '低通终点 720Hz': 'Low-pass end 720Hz',
  'AutoMix 设置已保存': 'AutoMix settings saved',
  '保存 AutoMix 设置失败': 'Failed to save AutoMix settings',
  '保存 AutoMix 设置': 'Save AutoMix settings',
  '修改 AutoMix 设置': 'Change AutoMix setting',
  'AutoMix 过渡切歌': 'AutoMix transition',
  制作人模式: 'Producer mode',
  '仅随机热播生效：按当前曲 BPM 与和声兼容挑选下一首，节奏匹配优先于热度；其他播放模式保持不变。':
    'Works only in Hot Shuffle: picks the next song by the current track’s BPM and harmonic compatibility, with tempo match ranked above popularity; other play modes stay unchanged.',
  '随机热播：按 BPM 与和声选下一首': 'Hot Shuffle: pick the next song by BPM and key',
  '当前不是随机热播，切到随机热播后生效': 'Not in Hot Shuffle; switch to Hot Shuffle to activate',
  修改制作人模式: 'Change producer mode',
  制作人模式已开启: 'Producer mode enabled',
  制作人模式已关闭: 'Producer mode disabled',
  切换制作人模式失败: 'Failed to toggle producer mode',
  保存制作人模式失败: 'Failed to save producer mode',
  保存制作人模式: 'Save producer mode',
}
