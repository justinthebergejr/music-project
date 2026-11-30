import { invoke } from '@tauri-apps/api/core';
import { forgetResolvedSources, retainResolvedSources } from './media';

/** One visible place for the policy; Rust receives the value instead of hardcoding it. */
export const DEFAULT_CACHE_CAP_BYTES = 500 * 1024 * 1024;

export interface CacheStats {
  bytes: number;
  files: number;
  capBytes: number;
}

export function cacheStats(capBytes: number = DEFAULT_CACHE_CAP_BYTES): Promise<CacheStats> {
  return invoke<CacheStats>('cache_stats', { capBytes });
}

/**
 * Evict oldest cached media until under the cap, protecting `keepPaths`.
 *
 * Rust reports successful deletions. Keep still-cached sources warm so revisiting
 * a song does not launch yt-dlp for a file and loopback URL that are already usable.
 */
export async function cacheEvict(capBytes: number, keepPaths: string[]): Promise<CacheStats> {
  const stats = await invoke<CacheStats & { evictedPaths?: string[] }>('cache_evict', { capBytes, keepPaths });
  if (Array.isArray(stats.evictedPaths)) forgetResolvedSources(stats.evictedPaths);
  else retainResolvedSources(keepPaths); // Conservative compatibility with an older native binary.
  return stats;
}
