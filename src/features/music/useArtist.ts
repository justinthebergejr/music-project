import { safeArtworkUrl } from '../../core/library/artwork';
import { artistMusic } from '../../core/platform/music';
import type { MusicArtist } from '../../core/music/types';
import { useLoad } from './useLoad';

/** Artist and Discography share one read per artist while the app is open. */
const cache = new Map<string, MusicArtist>();
const LIMIT = 30;

const pending = new Map<string, Promise<MusicArtist>>();

function loadArtist(id: string): Promise<MusicArtist> {
  const cached = cache.get(id);
  if (cached) return Promise.resolve(cached);
  let request = pending.get(id);
  if (!request) {
    request = artistMusic(id).then((artist) => {
      cache.set(id, artist);
      if (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
      return artist;
    }).finally(() => pending.delete(id));
    pending.set(id, request);
  }
  return request;
}

/** Read an artist ahead of time (the playing song's Info tab), banner image included. */
export function prefetchArtist(id: string | null): void {
  if (!id || cache.has(id)) return;
  loadArtist(id).then((artist) => {
    const banner = safeArtworkUrl(artist.artUrl);
    if (banner) { const image = new Image(); image.referrerPolicy = 'no-referrer'; image.src = banner; }
  }).catch(() => undefined);
}

export function useArtist(id: string | null) {
  return useLoad<MusicArtist>(id, () => loadArtist(id!), (key) => cache.get(key));
}
