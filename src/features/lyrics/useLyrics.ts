import { useEffect, useState } from 'react';
import type { Track } from '../../core/library/types';
import type { Lyrics } from '../../core/lyrics/types';
import { lyricsFor } from '../../core/platform/lyrics';

export type LyricsState =
  | { status: 'idle' | 'loading' | 'none' | 'error'; lyrics: null }
  | { status: 'ready'; lyrics: Lyrics };

/** Found lyrics stay in memory for the session only, so going back to a song is instant. */
const found = new Map<string, Lyrics | null>();
const MAX_REMEMBERED = 64;

function remember(key: string, lyrics: Lyrics | null) {
  if (found.size >= MAX_REMEMBERED) found.delete(found.keys().next().value as string);
  found.set(key, lyrics);
}

export function useLyrics(track: Track | null, enabled = true): LyricsState {
  const key = track && enabled ? track.id : null;
  const [state, setState] = useState<{ key: string | null; value: LyricsState }>({ key: null, value: { status: 'idle', lyrics: null } });

  useEffect(() => {
    if (!key || !track) return;
    if (found.has(key)) return;
    let active = true;
    // Linked artist names are clean; the display text can carry extras like play counts.
    const artist = track.artists?.length ? track.artists.map((link) => link.name).join(', ') : (track.artist ?? '').split(' \u2022 ')[0];
    const videoId = track.id.startsWith('yt:') ? track.id.slice(3) : null;
    lyricsFor(track.title, artist, track.album, track.durationSec, videoId).then((lyrics) => {
      remember(key, lyrics);
      if (active) setState({ key, value: lyrics ? { status: 'ready', lyrics } : { status: 'none', lyrics: null } });
    }).catch(() => {
      if (active) setState({ key, value: { status: 'error', lyrics: null } });
    });
    return () => { active = false; };
    // The track object changes identity on every snapshot; the key is the identity.
  }, [key]);

  if (!key) return { status: 'idle', lyrics: null };
  if (found.has(key)) {
    const lyrics = found.get(key) ?? null;
    return lyrics ? { status: 'ready', lyrics } : { status: 'none', lyrics: null };
  }
  return state.key === key ? state.value : { status: 'loading', lyrics: null };
}
