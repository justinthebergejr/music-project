import { useEffect, useRef, type ReactNode } from 'react';
import type { ToolchainStatus } from '../core/platform/toolchain';
import { progressPercent } from '../core/platform/toolchain';
import { Icon } from './AppShell';

export function Diagnostics({
  environment, toolchain, activity, onRecheck, nativeAvailable, children,
}: {
  environment: string;
  toolchain: ToolchainStatus | null;
  activity: string | null;
  onRecheck: () => void;
  nativeAvailable: boolean;
  children: ReactNode;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      const details = disclosure.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  const close = () => {
    if (!disclosure.current) return;
    disclosure.current.open = false;
    disclosure.current.querySelector('summary')?.focus();
  };
  const percent = toolchain ? progressPercent(toolchain) : null;
  const tool = toolchain?.phase === 'ready'
    ? `yt-dlp ${toolchain.version ?? ''}`
    : toolchain?.phase === 'error' ? 'yt-dlp unavailable'
    : toolchain?.phase === 'downloading' ? (percent === null ? 'yt-dlp installing' : `yt-dlp ${Math.round(percent)}%`)
    : nativeAvailable ? 'yt-dlp checking' : 'Native audio unavailable';
  return (
    <>
      <div className="runtime-status">
        <span>{environment}</span><span className="status-separator" aria-hidden="true">·</span>
        <span data-error={toolchain?.phase === 'error' || undefined}>{tool}</span>
        {activity && <output aria-live="polite">{activity}</output>}
      </div>
      <details className="diagnostics" ref={disclosure} onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); }
      }}>
        <summary>Diagnostics</summary>
        <div className="diagnostics-popover" id="diagnostics">
          <div className="diagnostics-toolbar">
            <button onClick={onRecheck} disabled={!nativeAvailable}>Recheck toolchain</button>
            <button className="icon-button" onClick={close} aria-label="Close diagnostics"><Icon name="close" /></button>
          </div>
          {toolchain?.phase === 'error' && toolchain.detail && <p className="diagnostics-error">{toolchain.detail}</p>}
          {children}
        </div>
      </details>
    </>
  );
}
