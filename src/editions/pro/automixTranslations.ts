/** Pro 版 AutoMix 设置卡片与操作日志的英文翻译。 */
export const AUTOMIX_EN_TEXT: Record<string, string> = {
  'AutoMix 自动混音': 'AutoMix',
  '切歌时让当前歌曲与下一首重叠过渡。选择过渡家族与细分档位，或关闭恢复普通换歌。':
    'Overlap the current song with the next one on track change. Pick a transition family and variant, or turn it off for normal transitions.',
  过渡家族: 'Transition family',
  '不同家族使用不同的过渡手法；任意音乐均可使用，下方标注更适合的类型':
    'Each family uses a different mixing technique. Every track can use any option; the recommended styles are shown below.',
  'AutoMix 过渡家族': 'AutoMix transition family',
  细分档位: 'Variant',
  '同一家族下的时长与力度细分；所有档位共用安全兜底，自动处理静音与节拍异常':
    'Fine-tunes length and intensity within the family. Every variant shares the same safety fallbacks for silence and unreliable beats.',
  'AutoMix 细分档位': 'AutoMix transition variant',
  柔滑: 'Smooth',
  节拍: 'Beat',
  滤波: 'Filter',
  切点: 'Cut',
  '1-1 标准': '1-1 Standard',
  '1-2 短叠': '1-2 Short blend',
  '1-3 自然': '1-3 Natural',
  '1-4 长融': '1-4 Long blend',
  '2-1 贴拍': '2-1 Beat match',
  '2-2 快接': '2-2 Quick beat',
  '2-3 乐句长混': '2-3 Phrase blend',
  '2-4 乐句快接': '2-4 Phrase quick',
  '3-1 标准': '3-1 Standard',
  '3-2 快切': '3-2 Quick cut',
  '3-3 轻量长扫': '3-3 Light long sweep',
  '4-1 直切': '4-1 Beat cut',
  '4-2 短扫切': '4-2 Short sweep cut',
  '约 2.4 秒平滑收束：当前歌曲先在全频下自然淡出到静音，下一首再从可听起点干声进入；两轨不重叠，保留原曲尾音与结束感。':
    'A 2.4-second smooth wind-down: the current song fades out at full spectrum to silence first, then the next starts dry from its first audible point; no overlap, preserving the outgoing track’s tail and sense of ending.',
  '更适合：抒情慢歌、流行人声、通用兜底': 'Best for: ballads, pop vocals, universal fallback',
  '约 2.4 秒收束': '~2.4s wind-down',
  先收束后进入: 'Wind down, then enter',
  不重叠: 'No overlap',
  '约 1.4 秒快速收束：当前歌曲更快淡出到静音后，下一首从可听起点干声进入；不重叠，适合常见流行结构与短前奏。':
    'A 1.4-second quick wind-down: the current song fades out faster to silence, then the next starts dry from its first audible point; no overlap, suited to common pop structures and short intros.',
  '更适合：流行热歌、说唱、摇滚、短前奏': 'Best for: pop hits, hip-hop, rock, short intros',
  '约 1.4 秒收束': '~1.4s wind-down',
  快速交接: 'Quick handoff',
  '约 0.7 秒轻微收束：尽量保留当前歌曲尾音、混响与终止式，下一首从可听起点干声进入；两轨不重叠。':
    'A 0.7-second light wind-down: keeps as much of the outgoing track’s tail, reverb and cadence as possible, then starts the next dry from its first audible point; no overlap.',
  '更适合：古典、钢琴/吉他、现场、慢歌': 'Best for: classical, piano/guitar, live tracks, ballads',
  '约 0.7 秒收束': '~0.7s wind-down',
  保留尾音: 'Tail preserved',
  '拍点/乐句对齐的约 12 秒等功率长融：当前曲在曲尾目标点附近的小节/拍点开始淡出，下一首从乐句/拍点进入，不改变速度与音高；曲速差导致拍点相位漂移超限时按安全窗口收紧，仍不足则降级强拍快接，保持连续不静默。':
    'A beat/phrase-aligned 12-second equal-power long blend: the outgoing track starts fading on a bar/beat near its target tail point and the next enters on its phrase/beat, without changing tempo or pitch. If tempo mismatch exceeds the safe beat-phase window, the overlap tightens or falls back to a quick beat blend while staying continuous.',
  '更适合：节奏接近的流行、电子、氛围、长时间混音':
    'Best for: similarly paced pop, electronic, ambient, long mixes',
  '拍点/乐句对齐': 'Beat/phrase aligned',
  '约 12 秒重叠': '~12s overlap',
  '分析两首歌的拍点，在当前歌曲拍点把下一首对齐切入并约 8 秒重叠，不改变速度与音高；下一首有可靠节拍时对齐其拍点，否则从首个可听点进入；当前曲拍点不可靠时回退标准柔滑。':
    'Analyzes the beats of both songs, enters the next track on a beat of the current song for an 8-second overlap without changing tempo or pitch; aligns to the next track’s beat when reliable, otherwise starts from its first audible point; falls back to standard smooth when the current beat is unreliable.',
  '更适合：节奏稳定的流行、R&B、舞曲': 'Best for: steady-tempo pop, R&B, dance',
  拍点对齐: 'Beat aligned',
  不变速: 'No tempo change',
  '在当前歌曲拍点把下一首对齐切入，约 3 秒内完成交接，不改变速度与音高；下一首有可靠节拍时对齐其拍点，否则从首个可听点进入；当前曲找不到可靠拍点时回退短叠。':
    'Cuts in on the current beat with a 3-second handoff without changing tempo or pitch; the next track enters on its own beat when reliable, otherwise from its first audible point. Falls back to a short blend when the current track has no reliable beat.',
  '更适合：流行、说唱、摇滚、强节奏热歌': 'Best for: pop, hip-hop, rock, strong-rhythm hits',
  '约 3 秒重叠': '~3s overlap',
  '分析两首歌的速度与四小节乐句边界：当前歌曲在曲尾最后一个乐句边界开始淡出，下一首从自身乐句起点进入，约 8 秒重叠、不变速；乐句分析置信不足时回退标准柔滑。':
    'Analyzes tempo and 4-bar phrase boundaries of both songs: the current track starts fading at its last phrase boundary near the end, and the next enters on its own phrase start, overlapping for 8 seconds without changing tempo; falls back to standard smooth when phrase confidence is low.',
  '更适合：流行、摇滚、电子、结构清晰的歌曲':
    'Best for: pop, rock, electronic, clearly structured tracks',
  乐句对齐: 'Phrase aligned',
  '在当前歌曲曲尾强拍切入，下一首对齐自身强拍进入，约 3 秒重叠、不变速；小节强拍置信不足时回退短叠。':
    'Cuts in on a bar downbeat near the end and enters the next song on its own downbeat with a 3-second overlap and no tempo change; falls back to a short blend when downbeat confidence is low.',
  '更适合：流行、说唱、摇滚、快节奏热歌': 'Best for: pop, hip-hop, rock, uptempo hits',
  小节对齐: 'Bar aligned',
  '当前歌曲尾段先用低通滤波收紧，在低通中淡出旧曲后再从下一首强起拍处用干声进入，避免旧曲突然恢复全频。':
    'Tightens the outgoing song with a low-pass sweep, fades it out while still filtered, then starts the next song dry on its strong onset so the old track never jumps back to full spectrum.',
  '更适合：电音、舞曲、高能量、摇滚': 'Best for: electronic, dance, high-energy, rock',
  低通扫频: 'Low-pass sweep',
  低通淡出: 'Filtered fade-out',
  强起拍切入: 'Strong onset entry',
  '约 2.4 秒快速低通扫频并在低通中淡出旧曲，再从下一首强起拍处用干声进入，减轻切换存在感，同时保留清晰的段落边界。':
    'A 2.4-second fast low-pass sweep that fades the old song out while filtered, then starts the next dry on its strong onset, softening the switch while keeping a clear section boundary.',
  '更适合：流行、说唱、摇滚、快歌': 'Best for: pop, hip-hop, rock, uptempo tracks',
  '约 2.4 秒交接': '~2.4s handoff',
  快速低通扫频: 'Fast low-pass sweep',
  '约 12 秒轻量低通长扫：以更浅的截止频率与更低的共振缓慢收紧旧歌，在低通中淡出后再从下一首强起拍处用干声进入。':
    'A 12-second light low-pass long sweep: gently tightens the outgoing track with a higher cutoff floor and lower resonance, fades it out while filtered, then starts the next song dry on its strong onset.',
  '更适合：抒情慢歌、氛围、流行、摇滚': 'Best for: ballads, ambient, pop, rock',
  '约 12 秒长扫': '~12s long sweep',
  轻量共振: 'Light resonance',
  '在当前歌曲拍点用约 0.3 秒极短交叉直接切到下一首；下一首有可靠节拍时对齐其拍点，否则从首个可听点进入；当前曲找不到可靠拍点时自动回退短叠。':
    'Cuts directly to the next song on the current beat with a 0.3-second micro-crossfade; the next track enters on its own beat when reliable, otherwise from its first audible point. Falls back to a short blend when the current track has no reliable beat.',
  '更适合：说唱、流行、摇滚、EDM Drop': 'Best for: hip-hop, pop, rock, EDM drops',
  '约 0.3 秒交叉': '~0.3s crossfade',
  拍点直切: 'On-beat cut',
  最少重叠: 'Minimal overlap',
  '在曲尾拍点前约 1.5 秒做短低通扫频并在低通中淡出旧曲，正好在拍点处以干声切入下一首；下一首有可靠节拍时对齐其拍点；当前曲拍点不可靠时回退曲尾短扫。':
    'Runs a short low-pass sweep about 1.5 seconds before a beat near the end, fades the old song out while filtered, then starts the next song dry right on the beat; aligns to the next song’s beat when reliable; falls back to a tail filter sweep when the current beat is unreliable.',
  '更适合：电音、舞曲、说唱、Drop 前切换':
    'Best for: electronic, dance, hip-hop, pre-drop switches',
  '约 1.5 秒短扫': '~1.5s short sweep',
  拍点切入: 'On-beat entry',
  'AutoMix 设置已保存': 'AutoMix settings saved',
  '保存 AutoMix 设置失败': 'Failed to save AutoMix settings',
  '保存 AutoMix 设置': 'Save AutoMix settings',
  '修改 AutoMix 设置': 'Change AutoMix setting',
  'AutoMix 过渡切歌': 'AutoMix transition',
}
