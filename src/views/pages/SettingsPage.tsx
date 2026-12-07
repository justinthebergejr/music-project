import type { ReactNode } from 'react';
import type { AccountPhase, AccountProfile } from '../../core/platform/account';
import { ColorSettings } from '../../features/theme/ColorSettings';

/** Account, playback source, and the developer Diagnostics disclosure. */
export function SettingsPage({ phase, profile, busy, nativeAvailable, onConnect, onDisconnect, source, audio, diagnostics }: {
  phase: AccountPhase; profile: AccountProfile | null; busy: boolean; nativeAvailable: boolean;
  onConnect: () => void; onDisconnect: () => void; source: ReactNode; audio: ReactNode; diagnostics: ReactNode;
}) {
  return (
    <div className="page settings-page">
      <header className="page-header"><h1>Settings</h1></header>
      <section className="settings-card" aria-labelledby="settings-account">
        <h2 id="settings-account">YouTube Music</h2>
        <div className="settings-row">
          <span>{!nativeAvailable ? 'Desktop app required' : phase === 'connected' ? (profile?.name ?? 'Connected')
            : phase === 'connecting' ? 'Signing in…' : 'Not signed in'}</span>
          {nativeAvailable && phase === 'connected' && <button type="button" onClick={onDisconnect} disabled={busy}>Sign out</button>}
          {nativeAvailable && phase === 'disconnected' && <button type="button" className="button-accent" onClick={onConnect} disabled={busy}>Sign in</button>}
        </div>
      </section>
      <section className="settings-card" aria-labelledby="settings-appearance">
        <h2 id="settings-appearance">Appearance</h2>
        <ColorSettings />
      </section>
      <section className="settings-card settings-audio" aria-label="Audio">{audio}</section>
      <section className="settings-card" aria-labelledby="settings-source">
        <h2 id="settings-source">Playback source</h2>
        {source}
      </section>
      <section className="settings-card settings-diagnostics" aria-label="Diagnostics">{diagnostics}</section>
    </div>
  );
}
