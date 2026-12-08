import { invoke } from '../../core/platform/bridge';
import { useEffect, useState } from 'react';

/** Blob URLs of logos already fetched this session (null: the artist has none). */
const logos = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

function load(id: string, name: string): Promise<string | null> {
  if (logos.has(id)) return Promise.resolve(logos.get(id) ?? null);
  let request = pending.get(id);
  if (!request) {
    request = invoke<ArrayBuffer>('artist_logo', { artistId: id, name })
      .then((bytes) => (bytes.byteLength > 0 ? URL.createObjectURL(new Blob([bytes], { type: 'image/png' })) : null))
      .catch(() => null)
      .then((url) => { logos.set(id, url); pending.delete(id); return url; });
    pending.set(id, request);
  }
  return request;
}

/** The artist's logo (Fanart.tv, else TheAudioDB), or null. Desktop only. */
export function useArtistLogo(id: string | null, name: string | null, native: boolean): string | null {
  const [url, setUrl] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!native || !id || !name || !/^UC[\w-]{1,62}$/u.test(id)) return;
    let active = true;
    void load(id, name).then((found) => { if (active) setUrl({ id, url: found }); });
    return () => { active = false; };
  }, [id, name, native]);
  if (id && logos.has(id)) return logos.get(id) ?? null;
  return url && url.id === id ? url.url : null;
}
