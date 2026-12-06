import { useEffect, useRef, useState } from 'react';
import type { AccountPhase, AccountProfile } from '../core/platform/account';
import { safeArtworkUrl } from '../core/library/artwork';
import { Icon } from './Icon';

/**
 * The title bar profile button is the YouTube Music sign-in entry. Signed out it starts
 * sign-in; otherwise it opens a small account menu (cancel or sign out).
 */
export function AccountButton({ phase, busy, error, profile, nativeAvailable, onConnect, onCancel, onDisconnect }: {
  phase: AccountPhase; busy: boolean; error: string | null; profile: AccountProfile | null;
  nativeAvailable: boolean; onConnect: () => void; onCancel: () => void; onDisconnect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Show a new sign-in error without another click.
  useEffect(() => { if (error) setOpen(true); }, [error]);
  useEffect(() => { if (phase === 'connected' && !error) setOpen(false); }, [phase, error]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const photo = safeArtworkUrl(profile?.photoUrl ?? null);
  const showPhoto = phase === 'connected' && photo && failedPhoto !== photo;
  const label = !nativeAvailable ? 'YouTube Music sign-in requires the desktop app'
    : phase === 'connected' ? `Account${profile?.name ? `: ${profile.name}` : ''}`
    : phase === 'connecting' ? 'Signing in to YouTube Music' : 'Sign in to YouTube Music';

  const click = () => {
    if (phase === 'disconnected' && !error) onConnect();
    else setOpen((value) => !value);
  };

  return (
    <div className="account" ref={root} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) { setOpen(false); button.current?.focus(); }
    }}>
      <button ref={button} type="button" className="avatar-button" data-phase={phase} aria-label={label} title={label}
        aria-haspopup={phase === 'disconnected' && !error ? undefined : 'dialog'} aria-expanded={open}
        disabled={!nativeAvailable || (busy && phase === 'disconnected')} onClick={click}>
        {showPhoto
          ? <img src={photo} alt="" referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)} />
          : phase === 'connected' && profile?.name
            ? <span className="avatar-initial" aria-hidden="true">{[...profile.name][0]?.toUpperCase()}</span>
            : <Icon name="user" />}
      </button>
      {open && (
        <div className="account-popover" role="dialog" aria-label="YouTube Music account">
          {phase === 'connected' && <>
            <div className="account-identity">
              <span className="account-avatar-large" aria-hidden="true">
                {showPhoto ? <img src={photo} alt="" referrerPolicy="no-referrer" /> : <Icon name="user" />}
              </span>
              <span><strong>{profile?.name ?? 'YouTube Music'}</strong><small>Connected</small></span>
            </div>
            <button type="button" className="menu-row" onClick={() => { setOpen(false); onDisconnect(); }} disabled={busy}>
              <Icon name="sign-out" />Sign out
            </button>
          </>}
          {phase === 'connecting' && <>
            <p className="account-state" role="status">Signing in…</p>
            <button type="button" className="menu-row" onClick={onCancel}><Icon name="close" />Cancel</button>
          </>}
          {phase === 'disconnected' && <>
            {error && <p className="account-error" role="status">{error}</p>}
            <button type="button" className="menu-row" onClick={() => { setOpen(false); onConnect(); }} disabled={busy}>
              <Icon name="user" />Sign in
            </button>
          </>}
        </div>
      )}
    </div>
  );
}
