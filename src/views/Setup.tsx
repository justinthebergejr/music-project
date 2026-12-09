import { useState, type CSSProperties, type ReactNode } from 'react';
import type { AccountPhase, AccountProfile } from '../core/platform/account';
import { closeWindow, customWindowControls, macTrafficLights, minimizeWindow, toggleMaximizeWindow } from '../core/platform/window';
import { CROSSFADES, type ColorScheme, type Settings, type ThemeMode } from '../core/settings/settings';
import type { ArtworkPalette } from '../core/theme/tokens';
import { Icon, LogoWordmark, type IconName } from './Icon';
import { ColorSchemePicker } from './ColorSchemePicker';
import { NameInput } from './NameInput';

type Step = 'welcome' | 'name' | 'look' | 'listening' | 'account';
const STEPS: { id: Step; label: string }[] = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'name', label: 'You' },
  { id: 'look', label: 'Look' },
  { id: 'listening', label: 'Listening' },
  { id: 'account', label: 'Account' },
];

const THEMES: { value: ThemeMode; label: string; icon: IconName }[] = [
  { value: 'dark', label: 'Dark', icon: 'sparkles' },
  { value: 'light', label: 'Light', icon: 'palette' },
  { value: 'system', label: 'System', icon: 'settings' },
];

function Toggle({ title, hint, checked, onChange }: { title: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="setup-toggle">
      <span className="title-stack"><span className="row-title">{title}</span><span className="row-subtitle">{hint}</span></span>
      <span className="switch"><input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} /></span>
    </label>
  );
}

/** A small live preview of the player in the chosen theme and accent. */
function Preview() {
  return (
    <div className="setup-preview" aria-hidden="true">
      <div className="setup-preview-art"><span /></div>
      <div className="setup-preview-meta"><b /><i /></div>
      <div className="setup-preview-bar"><span /></div>
      <div className="setup-preview-transport">
        <Icon name="shuffle" /><Icon name="previous" /><span className="setup-preview-play"><Icon name="pause" /></span><Icon name="next" /><Icon name="repeat" />
      </div>
      <div className="setup-preview-tabs"><span data-on="" /><span /><span /></div>
    </div>
  );
}

/**
 * First run, in four short steps: welcome, look (theme and accent, with a live preview),
 * listening (crossfade, autoplay, word-by-word lyrics) and the YouTube Music sign-in.
 * Everything here is also in Settings, and every step can be skipped.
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
  const [step, setStep] = useState<Step>('welcome');
  const [direction, setDirection] = useState<1 | -1>(1);
  const index = STEPS.findIndex((entry) => entry.id === step);
  const go = (next: number) => { setDirection(next > index ? 1 : -1); setStep(STEPS[Math.max(0, Math.min(STEPS.length - 1, next))].id); };
  const connected = account.phase === 'connected';
  const style = { '--accent': palette.accent, '--on-accent': palette.onAccent, '--accent-soft': palette.accentSoft,
    '--scrubber-accent': palette.scrubber ?? palette.accent } as CSSProperties;

  let body: ReactNode;
  if (step === 'welcome') {
    body = (
      <section className="setup-section setup-welcome" aria-labelledby="setup-title">
        <div className="setup-brand"><LogoWordmark /></div>
        <h1 id="setup-title">Your music, your way.</h1>
        <p className="setup-lead">YouTube Music with synced lyrics, music videos and a player that looks the way you like. A few quick choices and you're listening.</p>
        <div className="setup-actions">
          <button type="button" className="text-button" onClick={onDone}>Skip setup</button>
          <button type="button" className="button-accent" onClick={() => go(1)}>Get started</button>
        </div>
      </section>
    );
  } else if (step === 'name') {
    body = (
      <section className="setup-section" aria-labelledby="setup-title">
        <h1 id="setup-title">What's your name?</h1>
        <p className="setup-lead">For the greeting on Home. You can change it in Settings.</p>
        <div className="setup-field">
          <label className="setup-label" htmlFor="setup-name">Name</label>
          <NameInput id="setup-name" className="setup-input" value={settings.displayName} autoFocus
            placeholder={account.profile?.name?.split(/\s+/u)[0] ?? 'Your name'}
            onSave={(displayName) => onChange({ displayName })} onSubmit={() => go(index + 1)} />
        </div>
        <div className="setup-actions">
          <button type="button" className="text-button" onClick={() => go(index - 1)}>Back</button>
          <button type="button" className="button-accent" onClick={() => go(index + 1)}>Continue</button>
        </div>
      </section>
    );
  } else if (step === 'look') {
    body = (
      <section className="setup-section" aria-labelledby="setup-title">
        <h1 id="setup-title">Make it yours</h1>
        <div className="setup-field">
          <span className="setup-label">Theme</span>
          <div className="setup-themes" role="radiogroup" aria-label="Theme">
            {THEMES.map((theme) => (
              <button key={theme.value} type="button" role="radio" aria-checked={settings.theme === theme.value}
                className="setup-theme" data-theme-choice={theme.value} onClick={() => onChange({ theme: theme.value })}>
                <span className="setup-theme-swatch" aria-hidden="true"><i /><i /></span>
                <span>{theme.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="setup-field">
          <span className="setup-label">Accent</span>
          <ColorSchemePicker scheme={settings.colorScheme} customAccent={settings.customAccent}
            onScheme={(colorScheme: ColorScheme) => onChange({ colorScheme })}
            onCustomAccent={(customAccent) => onChange({ customAccent, colorScheme: 'custom' })} />
        </div>
        <div className="setup-actions">
          <button type="button" className="text-button" onClick={() => go(index - 1)}>Back</button>
          <button type="button" className="button-accent" onClick={() => go(index + 1)}>Continue</button>
        </div>
      </section>
    );
  } else if (step === 'listening') {
    body = (
      <section className="setup-section" aria-labelledby="setup-title">
        <h1 id="setup-title">How you listen</h1>
        <div className="setup-list">
          <label className="setup-toggle">
            <span className="title-stack"><span className="row-title">Crossfade</span><span className="row-subtitle">Blend each song into the next.</span></span>
            <select className="setup-select" value={settings.crossfadeSec} aria-label="Crossfade"
              onChange={(event) => onChange({ crossfadeSec: Number(event.target.value) })}>
              {CROSSFADES.map((sec) => <option key={sec} value={sec}>{sec === 0 ? 'Off' : `${sec} s`}</option>)}
            </select>
          </label>
          <Toggle title="Gapless playback" hint="No silence between songs on live albums and mixes."
            checked={settings.gapless} onChange={(gapless) => onChange({ gapless })} />
          <Toggle title="Autoplay similar songs" hint="Keep the music going when the queue ends."
            checked={settings.autoplay} onChange={(autoplay) => onChange({ autoplay })} />
          <Toggle title="Word-by-word lyrics" hint="Light up each word as it's sung."
            checked={settings.wordHighlight} onChange={(wordHighlight) => onChange({ wordHighlight })} />
          <Toggle title="Normalize volume" hint="Keep every song at a similar loudness."
            checked={settings.normalize} onChange={(normalize) => onChange({ normalize })} />
        </div>
        <div className="setup-actions">
          <button type="button" className="text-button" onClick={() => go(index - 1)}>Back</button>
          <button type="button" className="button-accent" onClick={() => go(index + 1)}>Continue</button>
        </div>
      </section>
    );
  } else {
    body = (
      <section className="setup-section" aria-labelledby="setup-title">
        <h1 id="setup-title">Bring your library</h1>
        <p className="setup-lead">Sign in to YouTube Music for your playlists, likes and recommendations. You can also listen without signing in.</p>
        <div className="setup-account">
          <span className="sign-in-icon"><Icon name={connected ? 'check' : 'user'} /></span>
          <div className="title-stack">
            <span className="row-title">{connected ? (account.profile?.name ?? 'Signed in')
              : account.phase === 'connecting' ? 'Signing in…' : 'YouTube Music'}</span>
            <span className="row-subtitle">{!nativeAvailable ? 'Desktop app required'
              : connected ? 'Library, likes and playlists are ready' : 'Opens Google sign-in in a window'}</span>
          </div>
          {nativeAvailable && !connected && (
            <button type="button" className="button-accent" onClick={onConnect} disabled={account.busy}>
              {account.phase === 'connecting' ? 'Waiting…' : 'Sign in'}
            </button>
          )}
        </div>
        {account.error && <p className="field-error" role="alert">{account.error}</p>}
        <p className="setup-footnote">Discord status and Last.fm scrobbling are in Settings → Integrations.</p>
        <div className="setup-actions">
          <button type="button" className="text-button" onClick={() => go(index - 1)}>Back</button>
          <button type="button" className={connected ? 'button-accent' : 'button-tonal'} onClick={onDone}>
            {connected ? 'Start listening' : 'Skip for now'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="setup" style={style} data-mac={macTrafficLights() || undefined}>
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
        <div className="setup-card" data-step={step}>
          <div className="setup-content">
            {step !== 'welcome' && (
              <ol className="setup-progress" aria-label="Setup steps">
                {STEPS.slice(1).map((entry, at) => (
                  <li key={entry.id} aria-current={entry.id === step ? 'step' : undefined} data-done={at + 1 < index || undefined}>
                    <span>{entry.label}</span>
                  </li>
                ))}
              </ol>
            )}
            <div key={step} className="setup-step" data-direction={direction}>{body}</div>
          </div>
          <div className="setup-aside"><Preview /></div>
        </div>
      </main>
    </div>
  );
}
