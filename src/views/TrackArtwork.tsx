import { useState } from 'react';
import { safeArtworkUrl } from '../core/library/artwork';

/** A keyed image boundary resets a failed request when the artwork URL changes. */
export function TrackArtwork({ url, title }: { url: string | null; title: string | null }) {
  const safe = safeArtworkUrl(url);
  return <ArtworkImage key={safe ?? 'placeholder'} url={safe} title={title} />;
}

function ArtworkImage({ url, title }: { url: string | null; title: string | null }) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return <div className="track-artwork"><img src={url} alt={`Artwork for ${title ?? 'current track'}`}
      referrerPolicy="no-referrer" onError={() => setFailed(true)} /></div>;
  }
  return (
    <div className="artwork-fallback" role="img" aria-label="Malice placeholder artwork; album artwork not loaded">
      <div className="artwork-sun" />
      <span>MALICE / SOUND IN MOTION</span>
    </div>
  );
}
