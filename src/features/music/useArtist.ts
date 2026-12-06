import { artistMusic } from '../../core/platform/music';
import type { MusicArtist } from '../../core/music/types';
import { useLoad } from './useLoad';

/** Artist and Discography share one read per artist while the app is open. */
const cache = new Map<string, MusicArtist>();
const LIMIT = 30;

export function useArtist(id: string | null) {
  return useLoad<MusicArtist>(id, async () => {
    const cached = id ? cache.get(id) : undefined;
    if (cached) return cached;
    const artist = await artistMusic(id!);
    cache.set(artist.id, artist);
    if (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
    return artist;
  });
}
