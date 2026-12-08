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
  // The position changes every tick, so a scheduled update must not be cancelled by the
  // next render: it is kept in a ref and only replaced when what it would send changes.
  const lastSent = useRef<{ key: string; at: number; position: number } | null>(null);
  const pending = useRef<{ key: string; timer: number } | null>(null);
  const latest = useRef({ positionSec, durationSec });
  latest.current = { positionSec, durationSec };
  useEffect(() => () => { if (pending.current) window.clearTimeout(pending.current.timer); }, []);
  useEffect(() => {
    if (!native) return;
    if (!discord || !discordAppId || !song) {
      if (pending.current) { window.clearTimeout(pending.current.timer); pending.current = null; }
      if (lastSent.current) { lastSent.current = null; void discordPresence(discordAppId, null).catch(() => undefined); }
      return;
    }
    const key = `${discordAppId}|${song.id}|${playing}`;
    const now = Date.now();
    const previous = lastSent.current;
    if (previous?.key === 'failed' && now - previous.at < 15000) return;
    const expected = previous ? previous.position + (playing ? (now - previous.at) / 1000 : 0) : 0;
    const jumped = previous !== null && previous.key === key && Math.abs(expected - positionSec) > 4;
    const sendKey = jumped ? `${key}|${Math.round(positionSec)}` : key;
    if (previous && previous.key === key && !jumped) return;
    if (pending.current?.key === sendKey) return;
    if (pending.current) window.clearTimeout(pending.current.timer);
    // Discord rate-limits updates; a burst of skips sends only the last one.
    const sameSong = previous?.key.split('|')[1] === song.id;
    const timer = window.setTimeout(() => {
      pending.current = null;
      const { positionSec: position, durationSec: length } = latest.current;
      lastSent.current = { key, at: Date.now(), position };
      void discordPresence(discordAppId, {
        title: song.title, artist: leadArtist(song) || 'Unknown artist', album: song.album ?? null,
        artUrl: song.artUrl ?? null, positionSec: position, durationSec: length, playing,
      }).then(() => console.info('[discord] status updated'), (error: unknown) => {
        console.warn(`[discord] ${String(error)}`);
        // Discord closed or not running: try again in a while, not on every tick.
        lastSent.current = { key: 'failed', at: Date.now(), position: 0 };
      });
    }, sameSong ? 300 : 1200);
    pending.current = { key: sendKey, timer };
  }, [native, discord, discordAppId, song, playing, positionSec]);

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
