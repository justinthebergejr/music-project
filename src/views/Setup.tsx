import { useState, type CSSProperties } from 'react';
import type { AccountPhase, AccountProfile } from '../core/platform/account';
import { closeWindow, customWindowControls, isMac, minimizeWindow, toggleMaximizeWindow } from '../core/platform/window';
import type { ColorScheme, Settings } from '../core/settings/settings';
import type { ArtworkPalette } from '../core/theme/tokens';
import { Icon, LogoWordmark } from './Icon';
import { ColorSchemePicker } from './ColorSchemePicker';

type Step = 'look' | 'account';

/**
 * First run: pick a color scheme and sign in to YouTube Music. Both can be changed later
 * in Settings, and both steps can be skipped.
 */
export function Setup({ settings, onChange, palette, account, nativeAvailable, onConnect, onDone }: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  palette: ArtworkPalette;
  account: { phase: AccountPhase; busy: boolean; error: string | null; profile: AccountProfile | null };
  nativeAvailable: boolean;
  onConnect: () => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState<Step>('look');
  const connected = account.phase === 'connected';
  const style = { '--accent': palette.accent, '--on-accent': palette.onAccent, '--accent-soft': palette.accentSoft,
    '--scrubber-accent': palette.scrubber ?? palette.accent } as CSSProperties;

  return (
    <div className="setup" style={style} data-mac={isMac || undefined}>
      <header className="setup-bar" data-tauri-drag-region>
        {customWindowControls() && (
          <div className="window-controls">
            <button type="button" aria-label="Minimize" onClick={() => void minimizeWindow()}><Icon name="minimize" /></button>
            <button type="button" aria-label="Maximize" onClick={() => void toggleMaximizeWindow()}><Icon name="maximize" /></button>
            <button type="button" className="window-close" aria-label="Close" onClick={() => void closeWindow()}><Icon name="close" /></button>
          </div>
        )}
      </header>
      <main className="setup-main">
        <div className="setup-card">
          <div className="setup-brand"><LogoWordmark /></div>
          <ol className="setup-steps" aria-label="Setup steps">
            <li aria-current={step === 'look' ? 'step' : undefined}>Look</li>
            <li aria-current={step === 'account' ? 'step' : undefined}>Account</li>
          </ol>

          {step === 'look' && (
            <section className="setup-section" aria-labelledby="setup-look">
              <h1 id="setup-look">Choose a color scheme</h1>
              <ColorSchemePicker scheme={settings.colorScheme} customAccent={settings.customAccent}
                onScheme={(colorScheme: ColorScheme) => onChange({ colorScheme })}
                onCustomAccent={(customAccent) => onChange({ customAccent, colorScheme: 'custom' })} />
              <div className="setup-actions">
                <span />
                <button type="button" className="button-accent" onClick={() => setStep('account')}>Continue</button>
              </div>
            </section>
          )}

          {step === 'account' && (
            <section className="setup-section" aria-labelledby="setup-account">
              <h1 id="setup-account">YouTube Music</h1>
              <div className="setup-account">
                <span className="sign-in-icon"><Icon name={connected ? 'check' : 'user'} /></span>
                <div className="title-stack">
                  <span className="row-title">{connected ? (account.profile?.name ?? 'Signed in')
                    : account.phase === 'connecting' ? 'Signing in…' : 'Not signed in'}</span>
                  <span className="row-subtitle">{!nativeAvailable ? 'Desktop app required'
                    : connected ? 'Library, likes and playlists' : 'Sign in for your library, likes and playlists'}</span>
                </div>
                {nativeAvailable && !connected && (
                  <button type="button" className="button-accent" onClick={onConnect} disabled={account.busy}>
                    {account.phase === 'connecting' ? 'Waiting…' : 'Sign in'}
                  </button>
                )}
              </div>
              {account.error && <p className="field-error" role="alert">{account.error}</p>}
              <div className="setup-actions">
                <button type="button" className="text-button" onClick={() => setStep('look')}>Back</button>
                <button type="button" className={connected ? 'button-accent' : 'button-tonal'} onClick={onDone}>
                  {connected ? 'Start listening' : 'Skip for now'}
                </button>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
