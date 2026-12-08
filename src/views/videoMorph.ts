import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Length of every music-video morph (cover ↔ video, panel ↔ theater). */
export const MORPH_MS = 380;
export const MORPH_EASING = 'cubic-bezier(0.22, 0.8, 0.2, 1)';

export interface Box { left: number; top: number; width: number; height: number }

/** Where the side panel's picture sits, so the theater can grow out of it and shrink back into it. */
export interface VideoOrigin {
  rect: Box;
  /** Width / height of what the panel shows: the video's own shape, or 1 for the square cover. */
  aspect: number;
  /** The panel video's current frame, held up while the theater's own video catches up. */
  frame: HTMLCanvasElement | null;
}

/** No morphs: the user asked for less motion, or the engine has no Web Animations (tests). */
export function reducedMotion(): boolean {
  if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return true;
  if (document.documentElement.dataset.motion === 'reduce') return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function animationsOf(element: Element): Animation[] {
  return typeof element.getAnimations === 'function' ? element.getAnimations() : [];
}

/** The largest box of `aspect` that fits centered in `box` (object-fit: contain). */
export function fit(box: Box, aspect: number): Box {
  if (!(aspect > 0) || box.width <= 0 || box.height <= 0) return box;
  const width = Math.min(box.width, box.height * aspect);
  const height = width / aspect;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

export function videoAspect(video: HTMLVideoElement | null | undefined): number | null {
  return video && video.videoWidth > 0 && video.videoHeight > 0 ? video.videoWidth / video.videoHeight : null;
}

/**
 * Copy the frame on screen into a canvas. The canvas only needs to be shown, never read,
 * so a cross-origin video is fine.
 */
export function grabFrame(video: HTMLVideoElement | null | undefined): HTMLCanvasElement | null {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  try {
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  } catch {
    return null;
  }
  canvas.className = 'video-poster-frame';
  canvas.style.setProperty('--ar', String(canvas.width / canvas.height));
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

/** Show `frame` (or nothing) inside `host`. */
export function showPoster(host: HTMLElement | null, frame: HTMLCanvasElement | null) {
  if (!host) return;
  if (frame) host.replaceChildren(frame);
  else host.replaceChildren();
}

/**
 * Move and uniformly scale `element` so that `subject` (a box inside it, in viewport
 * coordinates) lines up with `target`. `direction` 'in' starts at the target and ends in place.
 */
export function flyBetween(element: HTMLElement, subject: Box, target: Box, direction: 'in' | 'out'): Animation | null {
  if (reducedMotion() || subject.width <= 0 || target.width <= 0) return null;
  const own = element.getBoundingClientRect();
  const scale = target.width / subject.width;
  // A target off screen or a stale measurement would fling the view somewhere odd: skip.
  if (!Number.isFinite(scale) || scale < 0.03 || scale > 3 || target.width > window.innerWidth * 1.5) return null;
  const dx = target.left + target.width / 2 - (subject.left + subject.width / 2);
  const dy = target.top + target.height / 2 - (subject.top + subject.height / 2);
  const transformOrigin = `${subject.left + subject.width / 2 - own.left}px ${subject.top + subject.height / 2 - own.top}px`;
  const moved = { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, transformOrigin };
  const home = { transform: 'translate(0px, 0px) scale(1)', transformOrigin };
  // Opening holds the start pose only until it begins; closing holds the end pose until unmount.
  // Neither can leave the view stuck part-way once it is done or interrupted.
  return element.animate(direction === 'in' ? [moved, home] : [home, moved],
    { duration: MORPH_MS, easing: MORPH_EASING, fill: direction === 'in' ? 'backwards' : 'forwards' });
}

/**
 * Keeps the last non-null value around for `ms` after it goes null, so a closing view can
 * animate out before it unmounts.
 */
export function usePresence<T>(value: T | null, ms: number): { value: T | null; leaving: boolean } {
  const [kept, setKept] = useState<T | null>(value);
  if (value !== null && value !== kept) setKept(value);
  useEffect(() => {
    if (value !== null || kept === null) return;
    const timer = window.setTimeout(() => setKept(null), ms);
    return () => window.clearTimeout(timer);
  }, [value, kept, ms]);
  return { value: value ?? kept, leaving: value === null && kept !== null };
}

/**
 * When `shape` changes, animate the element's width and height from where it was to its
 * new CSS size instead of snapping (aspect-ratio alone does not transition).
 */
export function useSizeMorph(ref: RefObject<HTMLElement | null>, shape: string, enabled: boolean) {
  const last = useRef<{ width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const running = animationsOf(element);
    const now = element.getBoundingClientRect();
    const from = running.length ? { width: now.width, height: now.height } : last.current;
    for (const animation of running) animation.cancel();
    const to = element.getBoundingClientRect();
    last.current = { width: to.width, height: to.height };
    if (!enabled || !from || reducedMotion()) return;
    if (Math.abs(from.width - to.width) < 1 && Math.abs(from.height - to.height) < 1) return;
    element.animate([
      { width: `${from.width}px`, height: `${from.height}px` },
      { width: `${to.width}px`, height: `${to.height}px` },
    ], { duration: MORPH_MS, easing: MORPH_EASING });
  }, [ref, shape, enabled]);

  // Window and panel resizes change the size without a shape change.
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (animationsOf(element).length) return;
      const box = element.getBoundingClientRect();
      last.current = { width: box.width, height: box.height };
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
}
