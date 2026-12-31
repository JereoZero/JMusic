import AlbumsView from './AlbumsView'

/** 独立的歌手视图：与专辑视图共用实现，但各自保留独立常驻实例与浏览状态 */
export default function ArtistsView() {
  return <AlbumsView mode="artists" />
}
