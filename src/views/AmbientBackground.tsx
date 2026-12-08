import { useState, type CSSProperties } from 'react';

/** Shared shell/theater treatment. CSS moves the colors; React never ticks the animation. */
export function AmbientBackground({ className, hidden = false }: { className: string; hidden?: boolean }) {
  // Anchor both views to the same clock so opening theater doesn't restart the drift.
  const [elapsed] = useState(() => `${-performance.now() / 1000}s`);
  return (
    <div className={`ambient-background ${className}`} data-hidden={hidden || undefined} aria-hidden="true"
      style={{ '--ambient-elapsed': elapsed } as CSSProperties}>
      <span /><span /><span /><span />
    </div>
  );
}
