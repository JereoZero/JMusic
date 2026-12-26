import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useLanguageStore } from '../stores/languageStore'

/**
 * 空白区域右键的随机提示词池。
 * 语气统一为「轻松调侃 + 顺手介绍一个用法」，每次右键随机替换上一条；
 * 首条保留最早那句，改为用户指定的「听个歌」版本。
 */
export const BLANK_AREA_CONTEXT_HINTS: readonly string[] = [
  'JlocalMusic 就想简单听个歌怎么了？',
  '我chovy！听歌软件给我拿好的啊',
  '卧操！有这么好的软件不早点告诉我',
  '歌词专辑图有问题 去找ai给你修啊',
  '你没歌曲资源别找我啊？我只是个本地软件！',
  '一直右键 你想干嘛？？？',
  '把设置里agent的skill 复制喂给ai，就可以ai操控我了！！',
  '点击logo 进入mini模式哦',
  '妈妈我终于找到不逆天的本地播放器了',
  '鼠标在进度条和音量条附近 滚一下滚轮试试',
  '不想听的歌就点隐藏啊，，反正也没删掉',
  '我不能搜本地的歌，下载自己去想方法！',
  '暂时播不了的歌先隐藏吧，文件还在',
  '歌有问题 去让ai修！',
  'J非常推荐主题色选第5个！',
  '别拖动歌了，你去设置里添加文件夹',
  '简单点，播放的方式简单点',
  '歌单听腻了？右键歌单，一键播放整个歌单',
  '歌手页右键歌手，这位歌手的全部歌直接开播',
  '专辑想听整张？右键专辑，第一项就是播放整个',
  '右键歌手或专辑，还能把整个歌手 / 专辑丢进歌单',
  '看哪首歌不顺眼？右键隐藏就行，文件还在',
  '右键歌手或专辑还能批量隐藏，背后的逻辑就是逐首隐藏',
  '右键歌词区就能切换 1 2 3 4 四种歌词样式，都在开发中',
  '歌词字号嫌小？右键歌词区就能调，别眯着眼听',
  '底栏专辑封面点一下，直接回到正在播放的歌',
  '按 Esc 退出全屏歌词，别对着屏幕干瞪眼',
  'mac 全屏后双击顶栏空白处，就能退出全屏',
  'mini 模式的右键菜单会跑出小窗，不用挤在框里点',
  '想安静听歌就点左上角 logo，一键缩进 mini 模式',
  '设置里能加多个音乐文件夹，别把歌全堆一个目录',
  '歌单能导入导出，换电脑不用一张一张重排',
  '封面丑？让 AI 修一下歌词专辑图，别委屈眼睛',
  '搜索框能搜歌、歌手、专辑，不用一首首翻',
  '进度条滚轮调播放位置，音量条滚轮调音量，记住没',
  '隐藏不是删除，想找回来去设置里翻',
  '这是我见过最听劝的本地播放器，右键还有彩蛋',
  '本地播放器不联网怎么了？能响就行',
  '放心右键，菜单不会咬你，提示倒是会换一句',
  '歌词点一下就直接跳过去，别光盯着它演',
  '歌单封面看腻了？右键歌单换一张',
  '歌手头像也能右键换封面，别让 TA 一直素颜',
  '底栏右侧把播放队列摊开，下一首是谁心里有点数',
  '表头点一下能排序，想批量折腾就点「多选」，Shift 还能连选',
  '歌词快了慢了？右键调偏移，别自己脑补拍子',
  '沉浸歌词右键第一项，直接滚回常规界面，别只会按 Esc',
  '样式 4 不是渲染坏了，它本来就这么狂',
  'mini 的位置、大小、歌词有没有开，我都替你记着',
  'mini 窗口能拉大，别把它当死小板砖',
  '音量忽大忽小？去设置开 ReplayGain，耳朵会谢谢你',
  '开了无缝播放，整张专辑就别暂停，让它一口气唱完',
  '换耳机不用重启，设置里直接切输出设备',
  '歌挪了文件夹？设置里重新定位，不用整库重扫',
  '设置里给音乐文件夹开监听，新歌自己会进来',
  '换电脑前先备份曲库，别等丢了才想起我',
  '关窗没退出？去托盘找我；键盘上的播放键我也认得',
  '双击歌文件也能用我打开；命令行 jlocal-cli 也不是摆设',
  '别问我为什么没有推荐歌单，我只管播放不管品味',
  '随机热播不是乱播，它还真在挑歌',
  '我可是win mac双休选手！',
]

/** 英文模式对应提示池：与 BLANK_AREA_CONTEXT_HINTS 逐条同序对齐 */
export const BLANK_AREA_CONTEXT_HINTS_EN: readonly string[] = [
  "JlocalMusic just wants to play some music—what's wrong with that?",
  "I'm Chovy! Hand me a proper music player already",
  "Holy crap! Why didn't anyone tell me about such a great app sooner?",
  'Lyric album art looks off? Ask an AI to fix it for you',
  "No music files? Don't come to me—I'm just a local app!",
  'Right-clicking over and over... what are you trying to do???',
  'Copy the Agent Skill from Settings into an AI and AI can control me for you!!',
  'Click the logo to enter mini mode',
  "Mom, I finally found a local player that isn't cursed",
  'Try scrolling your mouse wheel near the progress bar and volume slider',
  "Don't want to hear a song? Just hide it—the file isn't deleted",
  "I can't download music for you—figure out your own way to get it!",
  "I can't play encrypted formats—you can hide them",
  'Something wrong with a song? Ask an AI to fix it!',
  'J highly recommends picking the 5th theme color!',
  'Stop dragging songs around—add a folder in Settings instead',
  'Keep it simple: keep the way you play simple',
  'Tired of a playlist? Right-click it and play the whole playlist in one click',
  'On the Artists page, right-click an artist to play all of their songs',
  'Want a whole album? Right-click the album—the first option plays it all',
  'Right-click an artist or album to drop the whole thing into a playlist',
  "Can't stand a song? Right-click and hide it—the file is still there",
  'Right-click an artist or album to batch-hide; underneath it just hides songs one by one',
  'Right-click the lyrics area to switch among 4 lyric styles 1 2 3 4—all in development',
  "Lyrics look small? Right-click the lyrics area to adjust the size—don't squint",
  'Click the album cover in the bottom bar to jump back to the current song',
  "Press Esc to exit fullscreen lyrics—don't just glare at the screen",
  'In macOS fullscreen, double-click the empty top bar to exit fullscreen',
  "Mini mode's right-click menu opens outside the tiny window—no need to squeeze clicks inside",
  'Want quiet listening? Click the top-left logo to shrink into mini mode',
  "You can add multiple music folders in Settings—don't pile songs into one directory",
  'Playlists can be imported and exported—no redoing them one by one on a new computer',
  "Ugly cover? Ask an AI to fix the lyric album art—don't punish your eyes",
  'Search finds songs, artists, and albums—no need to browse one by one',
  'Scroll the progress bar to seek and the volume bar to change volume—remember?',
  "Hidden isn't deleted—go look in Settings to get it back",
  "The most feedback-friendly local player I've seen—and right-click has Easter eggs",
  'So what if a local player is offline? As long as it makes sound',
  "Right-click away—the menu won't bite, though the hint changes each time",
  "Click a lyric line to jump straight to it—don't just watch it perform",
  'Tired of a playlist cover? Right-click the playlist to swap it',
  "You can right-click an artist avatar to change the cover too—don't leave them bare-faced",
  "Open the play queue on the right of the bottom bar—know who's coming next",
  'Click a header to sort; use Multi-select for batch work, and Shift for range selection',
  "Lyrics too fast or slow? Right-click to adjust the offset—don't imagine the beat",
  'First item in the immersive lyrics right-click menu takes you straight back—no need to rely only on Esc',
  "Style 4 isn't broken rendering—it's just that wild by design",
  "I remember mini mode's position, size, and whether lyrics are open for you",
  "The mini window can be resized—don't treat it as a fixed little brick",
  'Volume keeps jumping? Turn on ReplayGain in Settings—your ears will thank you',
  "With gapless playback on, don't pause the album—let it finish in one breath",
  'Switch headphones without restarting—change the output device in Settings',
  'Moved a song folder? Relocate it in Settings—no need to rescan the whole library',
  'Turn on folder watching for a music folder in Settings—new songs come in by themselves',
  "Back up your library before switching computers—don't wait until it's lost",
  'Closed the window without quitting? Find me in the tray; I know media keys too',
  "Double-click an audio file to open it with me; jlocal-cli isn't just decoration either",
  "Don't ask why there are no recommended playlists—I only play, I don't judge taste",
  "Hot Shuffle isn't pure random—it really does pick songs",
  "I'm a dual-platform Windows & Mac contender!",
]

/** 最早那句提示的兼容导出（现为提示词池第一条） */
export const BLANK_AREA_CONTEXT_HINT = BLANK_AREA_CONTEXT_HINTS[0]

/** 停留时间：原 1800ms 基础上加约 0.5s，方便看清长句 */
export const BLANK_AREA_CONTEXT_HINT_DURATION_MS = 2300

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]'

let lastHintIndex = -1

/** 随机取一条提示，避免连续两次右键出现同一句 */
export function pickBlankAreaContextHint(language?: 'zh' | 'en'): string {
  const pool =
    (language ?? useLanguageStore.getState().language) === 'en'
      ? BLANK_AREA_CONTEXT_HINTS_EN
      : BLANK_AREA_CONTEXT_HINTS
  const length = pool.length
  let index = Math.floor(Math.random() * length)
  if (index === lastHintIndex) index = (index + 1) % length
  lastHintIndex = index
  return pool[index]
}

function shouldShowBlankAreaContextHint(event: MouseEvent): boolean {
  // 歌曲 / 专辑 / 歌单 / 歌词 / 侧栏 / mini 等已有自定义右键菜单的区域都会先 preventDefault，
  // 这里只接住没有自定义菜单的空白区域，避免重复弹提示。
  if (event.defaultPrevented) return false
  const target = event.target as HTMLElement | null
  if (!target || typeof target.closest !== 'function') return true
  // 输入框等可编辑区域保留原生复制 / 粘贴菜单
  return !target.closest(EDITABLE_SELECTOR)
}

/**
 * 空白区域右键：不弹 WebView 原生菜单，也不留空，改为一句随机轻量提示。
 * 复用同一个 sonner id，连续右键时在原位置替换文案而不是叠加多条。
 */
export function useBlankAreaContextHint(): void {
  // 自己兜底关闭计时：sonner 在同 id 反复更新时可能不重新计时，导致提示永久卡住。
  // 每次右键重置定时器，到期由我们显式 dismiss，保证提示一定会消失。
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const language = useLanguageStore((s) => s.language)

  useEffect(() => {
    const hintId = 'blank-area-context-hint'
    const clearDismissTimer = () => {
      if (dismissTimerRef.current !== null) {
        clearTimeout(dismissTimerRef.current)
        dismissTimerRef.current = null
      }
    }
    const handleContextMenu = (event: MouseEvent) => {
      if (!shouldShowBlankAreaContextHint(event)) return
      event.preventDefault()
      clearDismissTimer()
      toast(pickBlankAreaContextHint(language), {
        id: hintId,
        duration: BLANK_AREA_CONTEXT_HINT_DURATION_MS,
      })
      dismissTimerRef.current = setTimeout(() => {
        dismissTimerRef.current = null
        toast.dismiss(hintId)
      }, BLANK_AREA_CONTEXT_HINT_DURATION_MS)
    }

    window.addEventListener('contextmenu', handleContextMenu)
    return () => {
      window.removeEventListener('contextmenu', handleContextMenu)
      clearDismissTimer()
      toast.dismiss(hintId)
    }
  }, [language])
}
