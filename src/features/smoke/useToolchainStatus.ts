import { useCallback, useEffect, useState } from 'react';
import { ensureToolchain, onToolchainStatus, type ToolchainStatus } from '../../core/platform/toolchain';
import { hasBackend, isWeb } from '../../core/platform/runtime';

/**
 * Launch-time toolchain bootstrap.
 *
 * The returned status is authoritative; progress events are a nicety. A failed event
 * subscription must not prevent the install from running, which is why both paths call
 * the same `apply` function.
 */
export function useToolchainStatus(
  onStatus: (status: ToolchainStatus) => void,
  onNote: (line: string) => void,
): { status: ToolchainStatus | null; recheck: () => void } {
  const [status, setStatus] = useState<ToolchainStatus | null>(null);

  const apply = useCallback(
    (next: ToolchainStatus) => {
      setStatus(next);
      onStatus(next);
    },
    [onStatus],
  );

  useEffect(() => {
    if (!hasBackend()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    const handle = (next: ToolchainStatus) => {
      if (!cancelled) apply(next);
    };

    void (async () => {
      try {
        const stop = await onToolchainStatus(handle);
        if (cancelled) { stop(); return; }
        unlisten = stop;
      } catch (error) {
        onNote(`toolchain events unavailable: ${String(error)}`);
      }
      if (cancelled) return;
      try {
        handle(await ensureToolchain(false));
      } catch (error) {
        handle({
          phase: 'error',
          version: null,
          path: null,
          detail: String(error),
          received: 0,
          total: 0,
        });
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [apply, onNote]);

  // The web server installs yt-dlp itself at start and sends no progress events: ask
  // again every few seconds until it is ready.
  useEffect(() => {
    if (!isWeb() || status?.phase === 'ready') return;
    const timer = window.setInterval(() => { void ensureToolchain(false).then(apply).catch(() => undefined); }, 4000);
    return () => window.clearInterval(timer);
  }, [apply, status?.phase]);

  const recheck = useCallback(() => {
    if (!hasBackend()) return;
    void ensureToolchain(true).then(apply).catch((error) => {
      apply({ phase: 'error', version: null, path: null, detail: String(error), received: 0, total: 0 });
    });
  }, [apply]);

  return { status, recheck };
}
