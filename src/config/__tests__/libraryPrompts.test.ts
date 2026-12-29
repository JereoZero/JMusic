import { describe, expect, it } from 'vitest'
import { APP_CONFIG } from '../index'
import { IS_PRO_EDITION } from '../edition'
import { FEATURES_PROMPT, REPAIR_PROMPT, buildLibraryPromptItems } from '../libraryPrompts'

describe('libraryPrompts', () => {
  it('运行时注入主音乐文件夹与副文件夹路径，并生成对应 JlocalData 入口', () => {
    const items = buildLibraryPromptItems({
      primaryFolder: '/Volumes/Music/主曲库/',
      secondaryFolders: [
        { name: 'link-a', target: '/Volumes/Extra/A' },
        { name: 'link-b', target: '/Volumes/Extra/B' },
      ],
    })
    const repair = items.find((item) => item.id === 'repair')!.prompt

    expect(repair).toContain('主音乐文件夹：/Volumes/Music/主曲库/')
    expect(repair).toContain('link-a → /Volumes/Extra/A')
    expect(repair).toContain('link-b → /Volumes/Extra/B')
    expect(repair).toContain('/Volumes/Music/主曲库/JlocalData')
    expect(repair).toContain('主文件夹内链接名「link-a」')
    expect(repair).toContain('JlocalData/{lyrics,album_covers,artist_avatars}')
    expect(repair).toContain('JlocalData/lyrics/<相对目录>/<音频名主干>.lrc')
    expect(repair).toContain('JlocalData/album_covers/<相对目录>/<音频名主干>.jpg')
    expect(repair).toContain('JlocalData/artist_avatars/<md5(归一化歌手名)>.jpg')
    expect(repair).toContain('300×300 JPEG')
    expect(repair).toContain('只保留 Unicode 字母与数字并转小写')
    expect(repair).toContain('offset.json')
    expect(repair).toContain('翻译歌词')
    expect(repair).toContain('.cover-sync-state.json')
    expect(repair).toContain('FixBox / JfixMusic')
    expect(repair).toContain('1.7.18 及以上')
    expect(repair).toContain('NCM 等支持内置解密的加密格式会直接显示并播放')
    expect(repair).toContain('95%–98%')
    expect(repair).toContain('先只读检查')
    expect(repair).toContain('等我明确同意后再执行')
    expect(repair).not.toContain('自动联网匹配')
    expect(repair).not.toContain('同目录的 cover.jpg / folder.jpg')
  })

  it('Windows 主路径使用反斜杠拼接 JlocalData', () => {
    const repair = buildLibraryPromptItems({
      primaryFolder: 'D:\\Music\\Library',
      secondaryFolders: [],
    })[0].prompt

    expect(repair).toContain('主音乐文件夹：D:\\Music\\Library')
    expect(repair).toContain('D:\\Music\\Library\\JlocalData')
    expect(repair).toContain('副文件夹：无')
  })

  it('设置页尚未加载到路径时给出只读定位回退，不猜测路径', () => {
    const repair = buildLibraryPromptItems()[0].prompt

    expect(repair).toContain('设置页尚未提供主音乐文件夹路径')
    expect(repair).toContain('com.jlocalmusic.app')
    expect(repair).toContain('library-root')
    expect(repair).toContain('music_folder')
    expect(repair).toContain('不要修改数据库')
    expect(repair).not.toContain('主音乐文件夹：\n')
    expect(REPAIR_PROMPT).toBe(repair)
  })

  it('功能提示词写入当前版本与当前构建差异，不保留旧 1.8 口径', () => {
    const items = buildLibraryPromptItems()
    const features = items.find((item) => item.id === 'features')!.prompt

    expect(features).toContain(`JlocalMusic ${APP_CONFIG.version}`)
    expect(features).toContain('当前构建是')
    expect(features).toContain('普通版与 Pro 版')
    expect(features).toContain('JlocalData/{lyrics,album_covers,artist_avatars}')
    expect(features).toContain('FixBox / JfixMusic')
    expect(features).toContain('系统媒体控制')
    expect(features).toContain('冷启动默认直接进入 Mini')
    expect(features).toContain('NCM 支持内置解密')
    expect(features).toContain('首次导入后会正常显示在曲库中')
    expect(features).toContain('专辑、歌手详情页的封面、信息头与左侧列表支持右键菜单')
    expect(features).toContain(
      '歌单详情支持搜索、排序、添加与移除歌曲，封面、信息头与左侧列表支持右键基础操作（不含前移 / 后移一位）'
    )
    if (IS_PRO_EDITION) {
      expect(features).toContain('支持 WMA / APE / TAK / MPC / WV / TTA 等扩展格式回退')
      expect(features).toContain('「设置 → 调试 → 开发者模式 → Pro 扩展格式」')
      expect(features).toContain('MKA、AC-3 / E-AC-3 / DTS / DTS-HD 裸流（实验性，默认关闭）')
      expect(features).toContain(
        'Pro 版的 WMA / APE / TAK / MPC / WV / TTA 默认开启、MKA 与 AC-3 / E-AC-3 / DTS / DTS-HD 裸流默认关闭'
      )
      expect(features).toContain('当前构建是Pro 版')
      expect(features).toContain('WVC 仍不支持')
    } else {
      expect(features).toContain('当前构建是普通版')
      expect(features).toContain(
        '普通版的 WMA / APE / TAK / MPC / WV / TTA / MKA / AC-3 / E-AC-3 / DTS / DTS-HD、两版的 WVC 与 TrueHD .thd 等'
      )
    }
    expect(features).not.toContain('1.8（当前版本 1.8.0.8）')
    expect(features).not.toContain('当前 1.8 的功能')
    expect(features).not.toContain('1.8（当前版本')
    expect(features).not.toContain('AI 控制（Agent）')
    expect(FEATURES_PROMPT).toBe(features)
  })
})
