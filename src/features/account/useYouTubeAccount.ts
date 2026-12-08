import { useCallback, useEffect, useState } from 'react';
import {
  accountError, accountProfile, accountStatus, cancelSignIn, onAccountStatus, signIn, signOut,
  type AccountPhase, type AccountProfile, type DeviceCode,
} from '../../core/platform/account';

export function useYouTubeAccount(nativeAvailable: boolean) {
  const [phase, setPhase] = useState<AccountPhase>('disconnected');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  // Web only: the code to enter at google.com/device while signing in.
  const [device, setDevice] = useState<DeviceCode | null>(null);

  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    const unlisten = onAccountStatus((status) => { if (active) { setPhase(status.phase); setDevice(status.device ?? null); } });
    accountStatus().then((status) => { if (active) setPhase(status.phase); }).catch(() => undefined);
    return () => { active = false; void unlisten.then((stop) => stop()); };
  }, [nativeAvailable]);

  // The avatar is cosmetic: a failed read leaves the generic profile icon.
  useEffect(() => {
    if (phase !== 'connected') { setProfile(null); return; }
    let active = true;
    accountProfile().then((value) => { if (active) setProfile(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [phase]);

  const run = useCallback(async (work: () => Promise<{ phase: AccountPhase }>) => {
    setBusy(true);
    setError(null);
    try {
      setPhase((await work()).phase);
    } catch (failure) {
      const message = accountError(failure);
      // Closing the window is a normal choice, not an error to show.
      if (message !== 'Sign-in cancelled') setError(message);
      accountStatus().then((status) => setPhase(status.phase)).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    phase, busy, error, profile, device,
    connect: () => run(signIn),
    disconnect: () => run(signOut),
    cancel: () => { void cancelSignIn().catch(() => undefined); },
  };
}
