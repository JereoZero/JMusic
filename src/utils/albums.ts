import { matchesSearchFields, prepareSearchQuery } from './pinyinMatch'
import type { Song } from '../types'
import { UNKNOWN_ARTIST, artistKeyOfName, displayArtistName, parseArtists } from './artistNames'

export { UNKNOWN_ARTIST, displayArtistName } from './artistNames'

/** 专辑视图的排序维度 */
export type AlbumSortKey = 'title' | 'artist' | 'count'

export interface AlbumSortOption {
  key: AlbumSortKey
  label: string
}

export const ALBUM_SORT_OPTIONS: AlbumSortOption[] = [
  { key: 'title', label: '专辑名' },
  // 用「歌手名」而不是「歌手」：专辑页顶部的浏览方式切换里也有一个「歌手」，
  // 两个同名按钮并排会让人分不清哪个是切换视图、哪个是排序
  { key: 'artist', label: '歌手名' },
  { key: 'count', label: '歌曲数' },
]

/** 专辑聚合结果（由曲库歌曲即时派生，不落库、不额外走 IPC） */
export interface Album {
  /** 分组键：专辑名 + 歌手（两个歌手同名专辑不会混在一起） */
  key: string
  name: string
  artist: string
  /** 这张专辑涉及到的全部歌手（含合作曲目的参与歌手），用于搜索和歌手筛选 */
  artists: string[]
  /** 与 artists 对应的分组键（小写），供筛选快速比对 */
  artistKeys: string[]
  songs: Song[]
  totalDuration: number
  /** 取封面的代表曲目（按曲库顺序的第一首） */
  coverSong: Song
}

/** 扫描器/元数据解析失败写入的英文占位值 → 中文展示名 */
const UNKNOWN_ALBUM = '未知专辑'

export type AlbumIdentitySong = Pick<Song, 'album' | 'artist'> & Partial<Pick<Song, 'album_artist'>>

/**
 * 专辑名归一化：统一全角标点，并去掉唱片标签里常见的版本后缀
 * （如「哎呦, 不错哦」「哎呦，不错哦」「哎呦,不错哦 [台湾首版]」应属于同一张专辑）。
 * 只处理明确的版本标记，避免误合并「(钢琴版)」「(Live)」等不同版本。
 */
function normalizeAlbumName(raw: string): string {
  let value = raw.trim().replace(/，/g, ',').replace(/（/g, '(').replace(/）/g, ')')

  const suffixPattern =
    /\s*[([]([^()[\]]*(?:珍藏版|纪念版|首版|再版|特别版|豪华版|限定版|典藏版|正式版|MASTER))[^()[\]]*[)\]]\s*$/i
  let previous = ''
  while (previous !== value) {
    previous = value
    value = value.replace(suffixPattern, '').trim()
  }

  // 中文之间的逗号统一不带空格：「哎呦, 不错哦」→「哎呦,不错哦」
  value = value.replace(/([\u3400-\u9fff])\s*,\s*([\u3400-\u9fff])/g, '$1,$2')
  return value.trim()
}

export function displayAlbumName(album: string | null | undefined): string {
  const trimmed = (album ?? '').trim()
  if (trimmed.length === 0 || /^unknown\s+album$/i.test(trimmed)) {
    return UNKNOWN_ALBUM
  }
  return normalizeAlbumName(trimmed) || UNKNOWN_ALBUM
}

/** 有效的显式专辑歌手标签（ALBUMARTIST）；缺失或占位值返回 null */
function explicitAlbumArtistOfSong(song: AlbumIdentitySong): string | null {
  const raw = (song.album_artist ?? '').trim()
  if (!raw || /^unknown\s+artist$/i.test(raw)) return null
  return raw
}

/**
 * 歌曲所属专辑的歌手（展示用）：优先专辑歌手标签（ALBUMARTIST），缺失或未知时回退歌曲歌手。
 * 合作歌曲的 artist 可能是「周杰伦 & 费玉清」，但 album_artist 仍是「周杰伦」。
 */
export function displayAlbumArtistName(song: AlbumIdentitySong): string {
  const albumArtist = explicitAlbumArtistOfSong(song)
  if (albumArtist) return albumArtist
  return displayArtistName(song.artist)
}

/**
 * 专辑归属歌手（分组用）：取专辑歌手 / 曲目歌手中的第一位作为主歌手。
 *
 * 很多曲库把合作曲的 artist 写成「主歌手/合作歌手」（如「Justin Bieber/BEAM」），
 * 而同一张专辑的独唱曲目 artist 只有「Justin Bieber」。若按完整歌手串分组，
 * 一首合作曲就会把同一张专辑拆成多张同名专辑。以第一位歌手作为专辑归属键，
 * 合作曲会回归主歌手的专辑；同名专辑的不同主歌手之间仍然分开。
 */
export function albumOwnerKeyOfSong(song: AlbumIdentitySong): string {
  const source = explicitAlbumArtistOfSong(song) ?? song.artist
  const primary = parseArtists(source)[0] ?? UNKNOWN_ARTIST
  return artistKeyOfName(primary)
}

/**
 * 歌曲 → 专辑分组键（与 `groupSongsByAlbum` 内保持一致，供「正在播放」徽标比对）。
 * 用 `\u0000` 分隔避免「专辑 A / 歌手 BC」与「专辑 AB / 歌手 C」撞键。
 * 专辑名做归一化；歌手部分使用主歌手键，保证合作曲与同专辑独唱曲命中同一张专辑。
 */
export function albumKeyOfSong(song: AlbumIdentitySong): string {
  return `${displayAlbumName(song.album).toLocaleLowerCase()}\u0000${albumOwnerKeyOfSong(song)}`
}

interface AlbumGroupDraft {
  album: Album
  /** 唱目录入时的完整歌手写法（小写键）→ 出现次数 / 显式专辑歌手次数 / 参与歌手数 */
  variants: Map<
    string,
    {
      display: string
      count: number
      explicitCount: number
      participants: number
      firstIndex: number
    }
  >
}

/**
 * 把歌曲列表按「专辑 + 主歌手」聚合为专辑列表（保持首次出现的顺序）。
 * 空专辑名 / Unknown Album 归为「未知专辑」，空歌手归为「未知歌手」。
 *
 * 分组归属歌手取专辑歌手标签（ALBUMARTIST）或曲目歌手的第一位：
 * 同一张专辑的独唱曲目与合作曲（如「Justin Bieber」与「Justin Bieber/BEAM」）会归入同一张专辑；
 * 专辑展示用的歌手名取组内出现最多的完整写法（并列时优先显式专辑歌手、再优先参与者更少者），
 * 避免把某一首合作曲的完整歌手串当成整张专辑的歌手名。
 *
 * 每张专辑的 `artists` / `artistKeys` 仍收集全部参与歌手（主歌手、合作曲歌手、显式专辑歌手），
 * 供搜索和歌手筛选使用。
 */
export function groupSongsByAlbum(songs: Song[]): Album[] {
  const drafts = new Map<string, AlbumGroupDraft>()
  let order = 0

  for (const song of songs) {
    const name = displayAlbumName(song.album)
    const ownerKey = albumOwnerKeyOfSong(song)
    const key = `${name.toLocaleLowerCase()}\u0000${ownerKey}`
    const explicitRaw = explicitAlbumArtistOfSong(song)
    const displayVariant = explicitRaw ?? displayArtistName(song.artist)
    const variantKey = displayVariant.toLocaleLowerCase()

    let draft = drafts.get(key)
    if (!draft) {
      const album: Album = {
        key,
        name,
        // 先占位为首次出现的写法，循环结束后按组内统计改写为主歌手展示名
        artist: displayVariant,
        artists: [],
        artistKeys: [],
        songs: [],
        totalDuration: 0,
        coverSong: song,
      }
      draft = { album, variants: new Map() }
      drafts.set(key, draft)
    }

    draft.album.songs.push(song)
    if (Number.isFinite(song.duration) && song.duration > 0) {
      draft.album.totalDuration += song.duration
    }

    const existingVariant = draft.variants.get(variantKey)
    if (existingVariant) {
      existingVariant.count += 1
      if (explicitRaw) existingVariant.explicitCount += 1
    } else {
      draft.variants.set(variantKey, {
        display: displayVariant,
        count: 1,
        explicitCount: explicitRaw ? 1 : 0,
        participants: parseArtists(explicitRaw ?? song.artist).length,
        firstIndex: order,
      })
      order += 1
    }
  }

  const albums: Album[] = []
  for (const draft of drafts.values()) {
    const { album } = draft
    const variants = Array.from(draft.variants.values())
    variants.sort(
      (a, b) =>
        b.count - a.count ||
        b.explicitCount - a.explicitCount ||
        a.participants - b.participants ||
        a.firstIndex - b.firstIndex
    )
    album.artist = variants[0]?.display ?? album.artist

    // 主歌手 + 每首歌的曲目歌手 + 显式 album_artist 都算这张专辑的参与歌手：
    // 搜索合作歌手或从歌手详情看「N 张专辑」时，都能命中合作专辑。
    const participantNames = new Set<string>(album.artistKeys)
    const addParticipant = (rawName: string | null | undefined, allowUnknown: boolean) => {
      const trimmed = (rawName ?? '').trim()
      if (!trimmed) return
      if (!allowUnknown && /^unknown\s+artist$/i.test(trimmed)) return
      for (const participant of parseArtists(trimmed)) {
        if (participant === UNKNOWN_ARTIST && !allowUnknown) continue
        const participantKey = artistKeyOfName(participant)
        if (participantNames.has(participantKey)) continue
        participantNames.add(participantKey)
        album.artists.push(participant)
        album.artistKeys.push(participantKey)
      }
    }
    addParticipant(album.artist, true)
    for (const song of album.songs) {
      addParticipant(song.artist, true)
      addParticipant(song.album_artist, false)
    }

    albums.push(album)
  }

  return albums
}

/** 专辑是否涉及某位歌手：覆盖专辑歌手、合作曲目的参与歌手（按分组键比对） */
export function albumBelongsToArtist(album: Album, artistKey: string): boolean {
  return album.artistKeys.includes(artistKey)
}

/** 按专辑名 / 歌手过滤（大小写不敏感，空查询原样返回） */
export function filterAlbums(albums: Album[], query: string): Album[] {
  const prepared = prepareSearchQuery(query)
  if (!prepared) return albums

  return albums.filter((album) =>
    matchesSearchFields([album.name, album.artist, ...album.artists], prepared)
  )
}

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })

function compareAlbums(a: Album, b: Album, sortBy: AlbumSortKey): number {
  switch (sortBy) {
    case 'title':
      return collator.compare(a.name, b.name) || collator.compare(a.artist, b.artist)
    case 'artist':
      return collator.compare(a.artist, b.artist) || collator.compare(a.name, b.name)
    case 'count':
      // 默认优先级：歌曲数 > 歌手名 > 专辑名（同歌曲数先把同一歌手的专辑排在一起）
      return (
        b.songs.length - a.songs.length ||
        collator.compare(a.artist, b.artist) ||
        collator.compare(a.name, b.name)
      )
  }
}

/** 返回排序后的新数组（不修改入参） */
export function sortAlbums(albums: Album[], sortBy: AlbumSortKey): Album[] {
  return [...albums].sort((a, b) => compareAlbums(a, b, sortBy))
}
