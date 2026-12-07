/**
 * App preferences: one small, validated document in local storage. No secrets live here
 * (the YouTube session and the Musixmatch token are kept by Rust in the OS credential
 * store). Unknown or malformed values fall back to defaults instead of breaking startup.
 */

export type ColorScheme = 'default' | 'custom' | 'artwork';
export type MotionSetting = 'system' | 'reduce';

/** Lyric sources Rust knows, in the default order. */
export const LYRICS_PROVIDERS = ['BiniLyrics', 'Musixmatch', 'Unison', 'LRCLIB', 'BetterLyrics', 'SimpMusic'] as const;
export type LyricsProvider = (typeof LYRICS_PROVIDERS)[number];
export interface ProviderSetting { name: LyricsProvider; on: boolean }

export const SPEEDS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const UI_SCALES = [0.9, 1, 1.1, 1.25] as const;
export type LyricsSize = 'small' | 'medium' | 'large';
export const CACHE_SIZES_MB = [512, 1024, 2048, 4096, 8192] as const;

export interface Settings {
  /** First-run setup finished (or skipped). */
  setupDone: boolean;
  colorScheme: ColorScheme;
  /** `#rrggbb`, used when `colorScheme` is `custom`. */
  customAccent: string;
  motion: MotionSetting;
  playbackRate: number;
  cacheMb: number;
  lyricsProviders: ProviderSetting[];
  lyricsSize: LyricsSize;
  /** Fill each word as it is sung, when the lyrics have word timing. */
  wordHighlight: boolean;
  /** Even out loudness between songs (a gentle compressor in the audio graph). */
  normalize: boolean;
  uiScale: number;
}

export const DEFAULT_SETTINGS: Settings = {
  setupDone: false,
  colorScheme: 'default',
  customAccent: '#b46cff',
  motion: 'system',
  playbackRate: 1,
  cacheMb: 2048,
  lyricsProviders: LYRICS_PROVIDERS.map((name) => ({ name, on: true })),
  lyricsSize: 'medium',
  wordHighlight: true,
  normalize: false,
  uiScale: 1,
};

const KEY = 'malice.settings';
const HEX = /^#[0-9a-f]{6}$/u;

export function parseSettings(raw: unknown): Settings {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const pick = <T>(candidate: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(candidate as T) ? candidate as T : fallback;
  return {
    setupDone: value.setupDone === true,
    colorScheme: pick(value.colorScheme, ['default', 'custom', 'artwork'] as const, DEFAULT_SETTINGS.colorScheme),
    customAccent: typeof value.customAccent === 'string' && HEX.test(value.customAccent.toLowerCase())
      ? value.customAccent.toLowerCase() : DEFAULT_SETTINGS.customAccent,
    motion: pick(value.motion, ['system', 'reduce'] as const, DEFAULT_SETTINGS.motion),
    playbackRate: pick(value.playbackRate, SPEEDS, DEFAULT_SETTINGS.playbackRate),
    cacheMb: pick(value.cacheMb, CACHE_SIZES_MB, DEFAULT_SETTINGS.cacheMb),
    lyricsProviders: parseProviders(value.lyricsProviders),
    lyricsSize: pick(value.lyricsSize, ['small', 'medium', 'large'] as const, DEFAULT_SETTINGS.lyricsSize),
    wordHighlight: value.wordHighlight !== false,
    normalize: value.normalize === true,
    uiScale: pick(value.uiScale, UI_SCALES, DEFAULT_SETTINGS.uiScale),
  };
}

/** The saved order, then any source added since (switched on), each name once. */
function parseProviders(raw: unknown): ProviderSetting[] {
  const out: ProviderSetting[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const { name, on } = entry as Record<string, unknown>;
      if (!LYRICS_PROVIDERS.includes(name as LyricsProvider) || out.some((p) => p.name === name)) continue;
      out.push({ name: name as LyricsProvider, on: on !== false });
    }
  }
  for (const name of LYRICS_PROVIDERS) if (!out.some((p) => p.name === name)) out.push({ name, on: true });
  return out;
}

function read(): Settings {
  try {
    const text = localStorage.getItem(KEY);
    return parseSettings(text ? JSON.parse(text) : null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  current ??= read();
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = parseSettings({ ...getSettings(), ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* preference only */ }
  for (const listener of listeners) listener();
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Tests only. */
export function resetSettingsForTests(): void {
  current = null;
}

// ---- Per-song lyric timing ------------------------------------------------------------
// Music videos and some releases start earlier or later than the synced lyrics. The fix
// belongs to the song, so it is remembered per track ID.

const OFFSETS_KEY = 'malice.lyrics.offsets';
const MAX_OFFSETS = 500;
export const OFFSET_STEP_MS = 250;
export const MAX_OFFSET_MS = 30_000;

function readOffsets(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OFFSETS_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [id, ms] of Object.entries(parsed as Record<string, unknown>)) {
      if (id.length <= 200 && typeof ms === 'number' && Number.isFinite(ms) && ms !== 0) {
        out[id] = clampOffset(ms);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function clampOffset(ms: number): number {
  return Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(ms / 50) * 50));
}

let offsets: Record<string, number> | null = null;
const offsetListeners = new Set<() => void>();

export function lyricsOffset(trackId: string | null): number {
  if (!trackId) return 0;
  offsets ??= readOffsets();
  return offsets[trackId] ?? 0;
}

export function setLyricsOffset(trackId: string, ms: number): void {
  offsets ??= readOffsets();
  const next = { ...offsets };
  const value = clampOffset(ms);
  delete next[trackId];
  if (value !== 0) next[trackId] = value;
  // Keep the newest entries when the list grows long.
  const ids = Object.keys(next);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_OFFSETS))) delete next[id];
  offsets = next;
  try { localStorage.setItem(OFFSETS_KEY, JSON.stringify(next)); } catch { /* preference only */ }
  for (const listener of offsetListeners) listener();
}

export function subscribeOffsets(listener: () => void): () => void {
  offsetListeners.add(listener);
  return () => { offsetListeners.delete(listener); };
}

export function resetOffsetsForTests(): void {
  offsets = null;
}
