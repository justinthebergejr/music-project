import { useCallback, useSyncExternalStore } from 'react';
import {
  getSettings, lyricsOffset, setLyricsOffset, subscribeOffsets, subscribeSettings, updateSettings, type Settings,
} from '../../core/settings/settings';

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettings);
  return [settings, updateSettings];
}

/** The lyric timing fix for one song, in milliseconds (positive: lyrics later). */
export function useLyricsOffset(trackId: string | null): [number, (ms: number) => void] {
  const read = useCallback(() => lyricsOffset(trackId), [trackId]);
  const offset = useSyncExternalStore(subscribeOffsets, read, read);
  const set = useCallback((ms: number) => { if (trackId) setLyricsOffset(trackId, ms); }, [trackId]);
  return [offset, set];
}
