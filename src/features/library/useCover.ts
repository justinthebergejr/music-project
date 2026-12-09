import { useEffect, useState } from 'react';
import { coverFor, thumbnailVideoId } from '../../core/platform/cover';

/** `url`, upgraded to the song's square album cover when it is a YouTube video thumbnail. */
export function useCover(url: string | null): string | null {
  const videoId = thumbnailVideoId(url);
  const [found, setFound] = useState<{ videoId: string; cover: string | null } | null>(null);
  useEffect(() => {
    if (!videoId) return;
    let active = true;
    void coverFor(videoId).then((cover) => { if (active) setFound({ videoId, cover }); });
    return () => { active = false; };
  }, [videoId]);
  return videoId && found?.videoId === videoId && found.cover ? found.cover : url;
}
