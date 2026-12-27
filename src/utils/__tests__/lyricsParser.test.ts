import { describe, it, expect, beforeEach } from 'vitest'
import {
  parseLrc,
  parseUnsyncedLyrics,
  findLyricLineIndex,
  getCachedParsedLyrics,
  cacheParsedLyrics,
  resetParsedLyricsCacheForTests,
  type LyricLine,
} from '../lyricsParser'
import { refreshLyricsCache, resetLyricsCacheForTests } from '../lyricsCache'

const LRC = `[00:05.500]第二句
[00:01.000]第一句
[00:03.200]第三句
[00:02.000]
[ti:标题]`

const LINES: LyricLine[] = [
  { time: 1000, text: '第一句' },
  { time: 3200, text: '第三句' },
  { time: 5500, text: '第二句' },
]

describe('lyricsParser parseLrc', () => {
  beforeEach(() => resetParsedLyricsCacheForTests())

  it('解析结果按时间升序排序并过滤空行 / 标签行', () => {
    const lines = parseLrc(LRC)
    expect(lines.map((line) => ({ time: line.time, text: line.text }))).toEqual(LINES)
  })

  it('空内容返回空数组', () => {
    expect(parseLrc('')).toEqual([])
  })

  it('同时间戳翻译行保留到 translation 字段', () => {
    const lines = parseLrc('[00:10.000]Hello world\n[00:10.000]你好世界\n[00:20.500]Second line')
    expect(lines).toEqual([
      { time: 10000, text: 'Hello world', translation: '你好世界' },
      { time: 20500, text: 'Second line' },
    ])
  })

  it('同时间戳多行翻译行全部保留并按换行连接', () => {
    const lines = parseLrc(
      '[00:10.000]Hello world\n[00:10.000]你好世界\n[00:10.000]こんにちは世界\n[00:20.500]Second line'
    )
    expect(lines).toEqual([
      { time: 10000, text: 'Hello world', translation: '你好世界\nこんにちは世界' },
      { time: 20500, text: 'Second line' },
    ])
  })

  it('外挂翻译文件按时间戳合并，同时间戳多行译文全部保留', () => {
    const main = '[00:01.000]第一句\n[00:02.000]第二句\n[00:03.000]第三句'
    const translation = '[00:02.000]译第二句\n[00:02.000]译第二句补充\n[00:01.000]译第一句'
    expect(parseLrc(main, translation)).toEqual([
      { time: 1000, text: '第一句', translation: '译第一句' },
      { time: 2000, text: '第二句', translation: '译第二句\n译第二句补充' },
      { time: 3000, text: '第三句' },
    ])
  })

  it('外挂翻译文件命中时间戳时覆盖内嵌翻译，未命中行保留内嵌翻译', () => {
    const main = '[00:01.000]第一句\n[00:01.000]内嵌译文\n[00:02.000]第二句\n[00:02.000]内嵌译文2'
    const translation = '[00:01.000]外挂译文'
    expect(parseLrc(main, translation)).toEqual([
      { time: 1000, text: '第一句', translation: '外挂译文' },
      { time: 2000, text: '第二句', translation: '内嵌译文2' },
    ])
  })

  it('外挂翻译未写 [offset] 时继承主文件 offset 并保持对齐', () => {
    const main = '[offset:200]\n[00:02.000]第一句\n[00:03.000]第二句'
    const translation = '[00:02.000]译第一句\n[00:03.000]译第二句'
    expect(parseLrc(main, translation)).toEqual([
      { time: 1800, text: '第一句', translation: '译第一句' },
      { time: 2800, text: '第二句', translation: '译第二句' },
    ])
  })

  it('外挂翻译自己的 [offset] 参与主行时间戳对齐', () => {
    const main = '[00:02.000]第一句\n[00:03.000]第二句'
    const translation = '[offset:200]\n[00:02.200]译第一句\n[00:03.200]译第二句'
    expect(parseLrc(main, translation)).toEqual([
      { time: 2000, text: '第一句', translation: '译第一句' },
      { time: 3000, text: '第二句', translation: '译第二句' },
    ])
  })

  it('外挂翻译负 [offset] 参与对齐，并支持与主文件 offset 叠加计算', () => {
    const main = '[offset:200]\n[00:02.000]第一句\n[00:03.000]第二句'
    const translation = '[offset:-200]\n[00:01.600]译第一句\n[00:02.600]译第二句'
    expect(parseLrc(main, translation)).toEqual([
      { time: 1800, text: '第一句', translation: '译第一句' },
      { time: 2800, text: '第二句', translation: '译第二句' },
    ])
    expect(
      parseLrc('[offset:200]\n[00:02.000]第一句', '[offset:200]\n[00:02.000]译第一句')
    ).toEqual([{ time: 1800, text: '第一句', translation: '译第一句' }])
  })

  it('外挂翻译自带 [offset] 时按自身偏移对齐，未命中的行不串位', () => {
    const main = '[00:02.000]第一句\n[00:03.000]第二句'
    const translation = '[offset:200]\n[00:02.200]译第一句\n[00:03.000]未对齐译文'
    expect(parseLrc(main, translation)).toEqual([
      { time: 2000, text: '第一句', translation: '译第一句' },
      { time: 3000, text: '第二句' },
    ])
  })

  it('外挂翻译与主行时间戳相差几毫秒时在容差内按最近行匹配', () => {
    const main = '[00:01.000]第一句\n[00:02.000]第二句'
    const translation = '[00:01.001]译第一句\n[00:01.999]译第二句'
    expect(parseLrc(main, translation)).toEqual([
      { time: 1000, text: '第一句', translation: '译第一句' },
      { time: 2000, text: '第二句', translation: '译第二句' },
    ])
  })

  it('容差匹配一对一且精确命中优先，超出容差仍不串位', () => {
    const main = '[00:01.000]第一句\n[00:01.040]紧邻句\n[00:02.000]精确句\n[00:03.000]超距句'
    const translation = '[00:01.010]最近译文\n[00:02.000]精确译文\n[00:03.100]距超距句太远'
    expect(parseLrc(main, translation)).toEqual([
      { time: 1000, text: '第一句', translation: '最近译文' },
      { time: 1040, text: '紧邻句' },
      { time: 2000, text: '精确句', translation: '精确译文' },
      { time: 3000, text: '超距句' },
    ])
  })

  it('行内多时间戳展开为各自文本的行，不残留时间戳', () => {
    const lines = parseLrc('[00:10.000]A [00:20.000]B\n[00:30.000]C')
    expect(lines).toEqual([
      { time: 10000, text: 'A' },
      { time: 20000, text: 'B' },
      { time: 30000, text: 'C' },
    ])
  })

  it('行首连续时间戳展开为多行相同文本', () => {
    const lines = parseLrc('[00:10][00:20]Chorus')
    expect(lines).toEqual([
      { time: 10000, text: 'Chorus' },
      { time: 20000, text: 'Chorus' },
    ])
  })

  it('[offset] 正负值按要求平移行时间，并做 0 下限与重排序', () => {
    expect(parseLrc('[offset:200]\n[00:10.000]A\n[00:20.000]B')).toEqual([
      { time: 9800, text: 'A' },
      { time: 19800, text: 'B' },
    ])
    expect(parseLrc('[offset:-200]\n[00:10.000]A\n[00:20.000]B')).toEqual([
      { time: 10200, text: 'A' },
      { time: 20200, text: 'B' },
    ])
    expect(parseLrc('[offset:5000]\n[00:01.000]A\n[00:02.000]B')).toEqual([
      { time: 0, text: 'A' },
      { time: 0, text: 'B' },
    ])
  })

  it('两位毫秒按标准 LRC 语义解析（.05 = 50ms）', () => {
    expect(parseLrc('[00:01.05]A')).toEqual([{ time: 1050, text: 'A' }])
  })

  it('解析增强 LRC 的 <mm:ss.xx> 逐词时间并去掉标签，保留词间空格与结束时间', () => {
    const lines = parseLrc(
      '[00:12.00]<00:12.00>I <00:12.30>see <00:12.65>trees <00:13.10>of <00:13.35>green <00:14.00>\n' +
        '[00:16.20]<00:16.20>Red <00:16.70>roses <00:17.20>too'
    )
    expect(lines).toEqual([
      {
        time: 12000,
        text: 'I see trees of green',
        words: [
          { time: 12000, text: 'I ', endTime: 12300 },
          { time: 12300, text: 'see ', endTime: 12650 },
          { time: 12650, text: 'trees ', endTime: 13100 },
          { time: 13100, text: 'of ', endTime: 13350 },
          { time: 13350, text: 'green', endTime: 14000 },
        ],
      },
      {
        time: 16200,
        text: 'Red roses too',
        words: [
          { time: 16200, text: 'Red ', endTime: 16700 },
          { time: 16700, text: 'roses ', endTime: 17200 },
          { time: 17200, text: 'too' },
        ],
      },
    ])
  })

  it('解析中文无空格增强 LRC，忽略行首空白和无效尖括号文本', () => {
    expect(parseLrc('[00:00.00] <00:00.04> 一杯<00:00.60>敬故乡<00:01.50>')).toEqual([
      {
        time: 0,
        text: '一杯敬故乡',
        words: [
          { time: 40, text: '一杯', endTime: 600 },
          { time: 600, text: '敬故乡', endTime: 1500 },
        ],
      },
    ])
    expect(parseLrc('[00:01.00]a < b <00:0x> c')).toEqual([{ time: 1000, text: 'a < b <00:0x> c' }])
  })

  it('增强 LRC 的词时间与行时间一起应用 [offset] 并兼容外挂翻译匹配', () => {
    const main = '[offset:200]\n[00:02.00]<00:02.00>你<00:02.20>好<00:02.50>\n[00:03.00]普通'
    const translation = '[00:02.00]hello'
    expect(parseLrc(main, translation)).toEqual([
      {
        time: 1800,
        text: '你好',
        words: [
          { time: 1800, text: '你', endTime: 2000 },
          { time: 2000, text: '好', endTime: 2300 },
        ],
        translation: 'hello',
      },
      { time: 2800, text: '普通' },
    ])
  })

  it('仅含词时间标签没有文本的增强 LRC 行被跳过', () => {
    expect(parseLrc('[00:01.00]<00:01.00>\n[00:02.00]下一句')).toEqual([
      { time: 2000, text: '下一句' },
    ])
  })
})

describe('lyricsParser findLyricLineIndex', () => {
  it('空数组返回 -1', () => {
    expect(findLyricLineIndex([], 5, 0)).toBe(-1)
  })

  it('第一句时间戳之前返回 -1', () => {
    expect(findLyricLineIndex(LINES, 0.5, 0)).toBe(-1)
  })

  it('边界时间点恰好等于行时间戳时命中该行', () => {
    expect(findLyricLineIndex(LINES, 1.0, 0)).toBe(0)
    expect(findLyricLineIndex(LINES, 3.2, 0)).toBe(1)
    expect(findLyricLineIndex(LINES, 5.5, 0)).toBe(2)
  })

  it('落在两行之间返回上一行', () => {
    expect(findLyricLineIndex(LINES, 2.0, 0)).toBe(0)
    expect(findLyricLineIndex(LINES, 4.0, 0)).toBe(1)
  })

  it('超过最后一行返回末行', () => {
    expect(findLyricLineIndex(LINES, 99, 0)).toBe(2)
  })

  it('正偏移（歌词延后显示）用更早的音频时间查行', () => {
    // 1.0s - 500ms = 500ms，仍在第一句之前
    expect(findLyricLineIndex(LINES, 1.0, 500)).toBe(-1)
    // 3.7s - 500ms = 3200ms，命中第三句（index 1）
    expect(findLyricLineIndex(LINES, 3.7, 500)).toBe(1)
  })

  it('负偏移（歌词提前）用更晚的音频时间查行', () => {
    // 0.5s - (-500ms) = 1000ms，命中第一句
    expect(findLyricLineIndex(LINES, 0.5, -500)).toBe(0)
  })
})

describe('lyricsParser 解析结果缓存', () => {
  beforeEach(() => {
    resetParsedLyricsCacheForTests()
    resetLyricsCacheForTests()
  })

  it('未命中返回 undefined，命中返回缓存行', () => {
    expect(getCachedParsedLyrics('/a.mp3')).toBeUndefined()
    cacheParsedLyrics('/a.mp3', LINES)
    expect(getCachedParsedLyrics('/a.mp3')).toBe(LINES)
  })

  it('空数组不写入负缓存', () => {
    cacheParsedLyrics('/b.mp3', [])
    expect(getCachedParsedLyrics('/b.mp3')).toBeUndefined()
  })

  it('refreshLyricsCache 清空解析缓存', () => {
    cacheParsedLyrics('/a.mp3', LINES)
    refreshLyricsCache()
    expect(getCachedParsedLyrics('/a.mp3')).toBeUndefined()
  })

  it('超过 100 条淘汰最早写入的一条', () => {
    for (let i = 0; i < 101; i++) cacheParsedLyrics(`/song-${i}.mp3`, [{ time: i, text: `${i}` }])
    expect(getCachedParsedLyrics('/song-0.mp3')).toBeUndefined()
    expect(getCachedParsedLyrics('/song-1.mp3')).toEqual([{ time: 1, text: '1' }])
  })
})

describe('lyricsParser 无时间轴歌词静态兜底', () => {
  it('保留纯文本行并剔除元数据、空行与纯时间戳行', () => {
    const content = '\uFEFF[ti:标题]\r\n[ar:歌手]\r\n第一行\r\n\r\n[00:01.00]\r\n第二行\r\n'
    expect(parseUnsyncedLyrics(content)).toEqual(['第一行', '第二行'])
  })

  it('只有元数据或空白时返回空数组', () => {
    expect(parseUnsyncedLyrics('[ti:标题]\n[ar:歌手]')).toEqual([])
    expect(parseUnsyncedLyrics('  \n ')).toEqual([])
  })
})
