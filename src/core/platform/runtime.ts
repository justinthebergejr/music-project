import { isTauri } from '@tauri-apps/api/core';

/** Runtime detection belongs beside the native commands, not in product views. */
export { isTauri };

/** The browser build that talks to malice-server (`npm run build:web`). */
export const isWeb = (): boolean => !isTauri() && import.meta.env.VITE_MALICE_WEB === '1';

/** Something that can browse, stream and sign in: the desktop app or the web server. */
export const hasBackend = (): boolean => isTauri() || isWeb();
