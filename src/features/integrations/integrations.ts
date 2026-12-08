import { invoke } from '../../core/platform/bridge';

export interface LastfmStatus { hasKeys: boolean; user: string | null }

export const lastfmStatus = () => invoke<LastfmStatus>('lastfm_status');
export const lastfmSetKeys = (apiKey: string | null, secret: string | null) =>
  invoke<LastfmStatus>('lastfm_set_keys', { apiKey, secret });
export const lastfmBegin = () => invoke<[string, string]>('lastfm_begin');
export const lastfmFinish = (token: string) => invoke<LastfmStatus>('lastfm_finish', { token });
export const lastfmSignOut = () => invoke<LastfmStatus>('lastfm_sign_out');
export const openSoundSettings = () => invoke<void>('open_sound_settings');

export interface PresenceInfo {
  title: string; artist: string; album: string | null; artUrl: string | null;
  positionSec: number; durationSec: number; playing: boolean;
}
export const discordPresence = (appId: string, presence: PresenceInfo | null) =>
  invoke<void>('discord_presence', { appId, presence });

export interface ScrobbleInfo { title: string; artist: string; album: string | null; durationSec: number; startedAt: number | null }
export const lastfmTrack = (scrobble: ScrobbleInfo) => invoke<void>('lastfm_track', { scrobble });
