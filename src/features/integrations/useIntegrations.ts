import { useEffect, useRef } from 'react';
import type { Track } from '../../core/library/types';
import { discordPresence, lastfmTrack } from './integrations';

/** Artist text without YouTube Music's " • album • year" tail. */
const leadArtist = (track: Track) => (track.artist ?? '').split(' • ')[0].trim();

/**
 * Discord "Listening to" status and Last.fm (now playing + scrobbles) for the song
 * playing now. Both are off unless switched on in Settings, and failures are quiet: the
 * music never waits on them.
 */
export function useIntegrations({ native, song, playing, positionSec, durationSec, discord, discordAppId, lastfm }: {
  native: boolean; song: Track | null; playing: boolean; positionSec: number; durationSec: number;
  discord: boolean; discordAppId: string; lastfm: boolean;
}) {
  // ---- Discord: on song change, play/pause, and after a seek (the timestamps move).
  const lastSent = useRef<{ key: string; at: number; position: number } | null>(null);
  useEffect(() => {
    if (!native) return;
    if (!discord || !discordAppId || !song) {
      if (lastSent.current) { lastSent.current = null; void discordPresence(discordAppId, null).catch(() => undefined); }
      return;
    }
    const key = `${song.id}|${playing}`;
    const now = Date.now();
    const previous = lastSent.current;
    const expected = previous ? previous.position + (playing ? (now - previous.at) / 1000 : 0) : 0;
    const jumped = previous !== null && Math.abs(expected - positionSec) > 4;
    if (previous && previous.key === key && !jumped) return;
    // Discord rate-limits updates; a burst of skips sends the last one.
    const timer = window.setTimeout(() => {
      lastSent.current = { key, at: Date.now(), position: positionSec };
      void discordPresence(discordAppId, {
        title: song.title, artist: leadArtist(song) || 'Unknown artist', album: song.album ?? null,
        artUrl: song.artUrl ?? null, positionSec, durationSec, playing,
      }).catch((error: unknown) => console.info(`[discord] ${String(error)}`));
    }, previous && previous.key.split('|')[0] === song.id ? 300 : 1200);
    return () => window.clearTimeout(timer);
  }, [native, discord, discordAppId, song, playing, positionSec, durationSec]);

  // ---- Last.fm: now playing at the start, a scrobble after half the song or 4 minutes
  // of actual listening (Last.fm's rule; songs under 30 s are never scrobbled).
  const listen = useRef<{ id: string; startedAt: number; heard: number; tick: number | null; scrobbled: boolean } | null>(null);
  useEffect(() => {
    if (!native || !lastfm || !song) return;
    if (listen.current?.id !== song.id) {
      listen.current = { id: song.id, startedAt: Math.floor(Date.now() / 1000), heard: 0, tick: null, scrobbled: false };
      if (playing) {
        void lastfmTrack({ title: song.title, artist: leadArtist(song), album: song.album ?? null, durationSec: Math.round(durationSec), startedAt: null })
          .catch((error: unknown) => console.info(`[last.fm] ${String(error)}`));
      }
    }
  }, [native, lastfm, song, playing, durationSec]);
  useEffect(() => {
    const entry = listen.current;
    if (!native || !lastfm || !song || !entry || entry.id !== song.id) return;
    const now = performance.now();
    if (playing && entry.tick !== null) entry.heard += Math.min(5, (now - entry.tick) / 1000);
    entry.tick = playing ? now : null;
    const length = durationSec > 0 ? durationSec : song.durationSec;
    if (!entry.scrobbled && length >= 30 && entry.heard >= Math.min(240, length / 2)) {
      entry.scrobbled = true;
      void lastfmTrack({ title: song.title, artist: leadArtist(song), album: song.album ?? null, durationSec: Math.round(length), startedAt: entry.startedAt })
        .catch((error: unknown) => console.info(`[last.fm] ${String(error)}`));
    }
  }, [native, lastfm, song, playing, positionSec, durationSec]);
}
