import { invokeWriteApi } from './types'

export async function playSong(path: string): Promise<void> {
  await invokeWriteApi<void>('play_song', { path })
}

export async function pauseSong(): Promise<void> {
  await invokeWriteApi<void>('pause_song')
}

export async function resumeSong(): Promise<void> {
  await invokeWriteApi<void>('resume_song')
}

export async function stopSong(): Promise<void> {
  await invokeWriteApi<void>('stop_song')
}

export async function seekSong(time: number): Promise<void> {
  await invokeWriteApi<void>('seek_song', { time })
}

export async function setVolume(volume: number): Promise<void> {
  await invokeWriteApi<void>('set_volume', { volume })
}
