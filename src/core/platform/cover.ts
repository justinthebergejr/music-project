import { invoke } from './bridge';
import { safeArtworkUrl } from '../library/artwork';

/**
 * Some lists (notably on the web server's sign-in) carry a song's video thumbnail instead
 * of its album cover. The square cover is looked up by video ID, a few at a time, and
 * remembered for the session. Music videos without a square cover keep their thumbnail.
 */
const LIMIT = 4;
const MAX_REMEMBERED = 600;
const covers = new Map<string, Promise<string | null>>();
const queue: (() => void)[] = [];
let running = 0;

/** The video ID in an `i.ytimg.com/vi/<id>/…` thumbnail URL, or null. */
export function thumbnailVideoId(url: string | null): string | null {
  if (!url) return null;
  const match = /^https:\/\/i\d{0,2}\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\//u.exec(url);
  return match ? match[1] : null;
}

/** The album cover for a video's song, or null when there is none (or the lookup failed). */
export function coverFor(videoId: string): Promise<string | null> {
  const known = covers.get(videoId);
  if (known) return known;
  if (covers.size >= MAX_REMEMBERED) covers.delete(covers.keys().next().value as string);
  const found = new Promise<string | null>((resolve) => {
    const run = () => {
      running += 1;
      invoke('music_cover', { videoId })
        .then((raw) => resolve(typeof raw === 'string' ? safeArtworkUrl(raw) : null))
        .catch(() => resolve(null))
        .finally(() => { running -= 1; queue.shift()?.(); });
    };
    if (running < LIMIT) run(); else queue.push(run);
  });
  covers.set(videoId, found);
  return found;
}
