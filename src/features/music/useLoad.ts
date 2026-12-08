import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Load one value per key. A newer key (or unmount) silences older requests, so a slow
 * page can never overwrite the one the user navigated to.
 */
export function useLoad<T>(key: string | null, load: () => Promise<T>, peek?: (key: string) => T | undefined) {
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string | null; busy: boolean }>(
    { key: null, data: null, error: null, busy: false });
  const sequence = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const run = useCallback((target: string | null) => {
    const token = ++sequence.current;
    if (target === null) { setState({ key: null, data: null, error: null, busy: false }); return; }
    setState((current) => ({ key: target, data: current.key === target ? current.data : null, error: null, busy: true }));
    loader.current().then(
      (data) => { if (sequence.current === token) setState({ key: target, data, error: null, busy: false }); },
      (error: unknown) => {
        if (sequence.current === token) {
          setState({ key: target, data: null, error: error instanceof Error ? error.message : 'Music unavailable', busy: false });
        }
      },
    );
  }, []);

  useEffect(() => { run(key); }, [key, run]);
  useEffect(() => () => { sequence.current += 1; }, []);

  const current = state.key === key;
  // A value already in the caller's cache shows on the first render, not after a load.
  const ready = key !== null && !(current && state.data !== null) ? peek?.(key) : undefined;
  if (ready !== undefined) return {
    data: ready, error: null, busy: false, retry: () => run(key),
    setData: (data: T | ((current: T) => T)) => setState((s) => {
      if (s.key !== key) return s;
      if (typeof data !== 'function') return { ...s, data };
      return s.data === null ? s : { ...s, data: (data as (current: T) => T)(s.data) };
    }),
  };
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    busy: key !== null && (!current || state.busy),
    retry: () => run(key),
    /** Replace the loaded value (or update it from the latest), only if the user is still on the same key. */
    setData: (data: T | ((current: T) => T)) => setState((s) => {
      if (s.key !== key) return s;
      if (typeof data !== 'function') return { ...s, data };
      return s.data === null ? s : { ...s, data: (data as (current: T) => T)(s.data) };
    }),
  };
}
