import { invokeWriteApi } from './types'

export async function playSong(path: string, operationId?: number): Promise<void> {
  await invokeWriteApi<void>(
    'play_song',
    operationId === undefined ? { path } : { path, operationId }
  )
}

export async function pauseSong(operationId?: number): Promise<void> {
  await invokeWriteApi<void>('pause_song', operationId === undefined ? undefined : { operationId })
}

export async function resumeSong(operationId?: number): Promise<void> {
  await invokeWriteApi<void>('resume_song', operationId === undefined ? undefined : { operationId })
}

export async function stopSong(operationId?: number): Promise<void> {
  await invokeWriteApi<void>('stop_song', operationId === undefined ? undefined : { operationId })
}

export async function seekSong(time: number): Promise<void> {
  await invokeWriteApi<void>('seek_song', { time })
}

export async function setVolume(volume: number): Promise<void> {
  await invokeWriteApi<void>('set_volume', { volume })
}
