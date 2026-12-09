import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauri } from './runtime';

/**
 * Windows draws Malice's own title bar controls. macOS keeps its native traffic lights
 * over an overlay title bar (see `tauri.macos.conf.json`).
 */
// iPhones say "like Mac OS X" and iPads say "Macintosh": a touch screen rules both out.
export const isMac = typeof navigator !== 'undefined' && /Mac/u.test(navigator.userAgent)
  && !/iPhone|iPad|iPod/u.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) < 2;
/** The desktop app on macOS: the traffic lights sit over the title bar, so it leaves room. */
export const macTrafficLights = () => isTauri() && isMac;
export const customWindowControls = () => isTauri() && !isMac;

export const minimizeWindow = () => getCurrentWindow().minimize();
export const toggleMaximizeWindow = () => getCurrentWindow().toggleMaximize();
export const closeWindow = () => getCurrentWindow().close();

export async function setFullscreenWindow(fullscreen: boolean): Promise<void> {
  if (isTauri()) {
    await getCurrentWindow().setFullscreen(fullscreen);
    return;
  }
  if (typeof document === 'undefined') return;
  if (fullscreen && !document.fullscreenElement) {
    await document.documentElement.requestFullscreen?.().catch(() => undefined);
  } else if (!fullscreen && document.fullscreenElement) {
    await document.exitFullscreen?.().catch(() => undefined);
  }
}

export async function isFullscreenWindow(): Promise<boolean> {
  if (isTauri()) {
    try { return await getCurrentWindow().isFullscreen(); } catch { return false; }
  }
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement);
}

/** UI scale: the webview's own zoom in the app, CSS zoom in the browser preview. */
export async function setUiScale(scale: number): Promise<void> {
  if (isTauri()) {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().setZoom(scale);
    // Native traffic lights don't zoom with the page; CSS uses this to keep clear of them.
    document.documentElement.style.setProperty('--ui-scale', String(scale));
  } else {
    (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = scale === 1 ? '' : String(scale);
  }
}
