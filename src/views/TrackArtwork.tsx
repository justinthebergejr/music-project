import { useState } from 'react';
import { highResolutionArtworkUrl, safeArtworkUrl } from '../core/library/artwork';
import { useCover } from '../features/library/useCover';

/** A keyed image boundary resets a failed request when the artwork URL changes. */
export function TrackArtwork({ url, title }: { url: string | null; title: string | null }) {
  const safe = useCover(safeArtworkUrl(url));
  return <ArtworkImage key={safe ?? 'placeholder'} url={safe} title={title} />;
}

function ArtworkImage({ url, title }: { url: string | null; title: string | null }) {
  const [attempt, setAttempt] = useState(0);
  const highResolution = highResolutionArtworkUrl(url);
  const sources = highResolution && highResolution !== url ? [highResolution, url] : [url];
  const source = sources[attempt];
  if (source) {
    return <div className="track-artwork"><img key={source} src={source} alt={`Artwork for ${title ?? 'current track'}`}
      referrerPolicy="no-referrer" onError={() => setAttempt((value) => value + 1)} /></div>;
  }
  return (
    <div className="artwork-fallback" role="img" aria-label="Artwork unavailable">
      <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
        <circle cx="24" cy="24" r="17" /><circle cx="24" cy="24" r="5" /><circle cx="24" cy="24" r="1" />
      </svg>
    </div>
  );
}
