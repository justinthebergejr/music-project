import type { AccountPhase } from '../core/platform/account';

/** Compact YouTube account control for the Music module header. */
export function AccountControl({ phase, busy, error, nativeAvailable, onConnect, onCancel, onDisconnect }: {
  phase: AccountPhase; busy: boolean; error: string | null; nativeAvailable: boolean;
  onConnect: () => void; onCancel: () => void; onDisconnect: () => void;
}) {
  if (!nativeAvailable) return null;
  return (
    <div className="account-control" role="group" aria-label="YouTube account">
      {error && <span className="account-error" role="status">{error}</span>}
      {phase === 'connecting' && <>
        <span className="account-state" role="status">Connecting…</span>
        <button type="button" onClick={onCancel}>Cancel</button>
      </>}
      {phase === 'connected' && <>
        <span className="account-state">Connected</span>
        <button type="button" onClick={onDisconnect} disabled={busy}>Disconnect</button>
      </>}
      {phase === 'disconnected' && (
        <button type="button" className="account-connect" onClick={onConnect} disabled={busy}>Connect</button>
      )}
    </div>
  );
}
