import { useCallback, useEffect, useState } from 'react';
import { ensureToolchain, onToolchainStatus, type ToolchainStatus } from '../../core/platform/toolchain';
import { isTauri } from '../../core/platform/runtime';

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
    if (!isTauri()) return;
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

  const recheck = useCallback(() => {
    if (!isTauri()) return;
    void ensureToolchain(true).then(apply).catch((error) => {
      apply({ phase: 'error', version: null, path: null, detail: String(error), received: 0, total: 0 });
    });
  }, [apply]);

  return { status, recheck };
}
