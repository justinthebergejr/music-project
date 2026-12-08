import { appDataDir, join } from '@tauri-apps/api/path';
import type { LibraryIO } from '../library/types';
import { invoke } from './bridge';
import { isWeb } from './runtime';

/**
 * The only place the library touches the native side.
 *
 * The path is derived from Tauri's app-data directory (never hardcoded). Rust validates
 * that the value is `library.json` directly inside that directory before reading,
 * writing, or backing it up.
 */
export async function libraryFilePath(): Promise<string> {
  return join(await appDataDir(), 'library.json');
}

/** The web build keeps the library in this browser; the server holds nobody's library. */
const KEY = 'malice.library';
const browserIO: LibraryIO = {
  async read() { try { return localStorage.getItem(KEY); } catch { return null; } },
  async writeAtomic(contents: string) { localStorage.setItem(KEY, contents); },
  async backup() {
    try { const old = localStorage.getItem(KEY); if (old !== null) localStorage.setItem(`${KEY}.bak`, old); } catch { /* nothing to keep */ }
  },
};

const nativeIO: LibraryIO = {
  async read(): Promise<string | null> {
    const path = await libraryFilePath();
    return invoke<string | null>('library_read', { path });
  },

  async writeAtomic(contents: string): Promise<void> {
    const path = await libraryFilePath();
    await invoke('library_write', { path, contents });
  },

  async backup(): Promise<void> {
    const path = await libraryFilePath();
    await invoke('library_backup', { path });
  },
};

export const libraryIO: LibraryIO = {
  read: () => (isWeb() ? browserIO : nativeIO).read(),
  writeAtomic: (contents) => (isWeb() ? browserIO : nativeIO).writeAtomic(contents),
  backup: () => (isWeb() ? browserIO : nativeIO).backup(),
};
