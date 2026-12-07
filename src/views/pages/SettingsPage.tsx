import { useEffect, useState, type ReactNode } from 'react';
import type { AccountPhase, AccountProfile } from '../../core/platform/account';
import { musixmatchTokenSaved, saveMusixmatchToken } from '../../core/platform/accountActions';
import {
  CACHE_SIZES_MB, SPEEDS, type ProviderSetting, type Settings,
} from '../../core/settings/settings';
import { ColorSchemePicker } from '../ColorSchemePicker';
import { Icon } from '../Icon';
import { Segmented, SelectMenu } from '../media';

export function speedLabel(rate: number): string {
  return `${rate.toString()}×`;
}

function sizeLabel(mb: number): string {
  return mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`;
}

/** Account, appearance, playback, lyrics, audio, and the developer Diagnostics disclosure. */
export function SettingsPage({ phase, profile, busy, nativeAvailable, onConnect, onDisconnect, settings, onChange, onRunSetup,
  source, audio, diagnostics }: {
  phase: AccountPhase; profile: AccountProfile | null; busy: boolean; nativeAvailable: boolean;
  onConnect: () => void; onDisconnect: () => void;
  settings: Settings; onChange: (patch: Partial<Settings>) => void; onRunSetup: () => void;
  source: ReactNode; audio: ReactNode; diagnostics: ReactNode;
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
        <ColorSchemePicker scheme={settings.colorScheme} customAccent={settings.customAccent}
          onScheme={(colorScheme) => onChange({ colorScheme })}
          onCustomAccent={(customAccent) => onChange({ customAccent, colorScheme: 'custom' })} />
        <div className="settings-row">
          <span>Motion</span>
          <Segmented label="Motion" value={settings.motion} onChange={(motion) => onChange({ motion })}
            options={[{ value: 'system', label: 'System' }, { value: 'reduce', label: 'Reduced' }]} />
        </div>
        <div className="settings-row">
          <span>First-run setup</span>
          <button type="button" onClick={onRunSetup}>Run again</button>
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-playback">
        <h2 id="settings-playback">Playback</h2>
        <div className="settings-row">
          <span>Speed</span>
          <SelectMenu label="Playback speed" value={String(settings.playbackRate)}
            options={SPEEDS.map((rate) => ({ value: String(rate), label: speedLabel(rate) }))}
            onChange={(value) => onChange({ playbackRate: Number(value) })} />
        </div>
        <div className="settings-row">
          <span>Cache size</span>
          <SelectMenu label="Cache size" value={String(settings.cacheMb)}
            options={CACHE_SIZES_MB.map((mb) => ({ value: String(mb), label: sizeLabel(mb) }))}
            onChange={(value) => onChange({ cacheMb: Number(value) })} />
        </div>
      </section>

      <section className="settings-card" aria-labelledby="settings-lyrics">
        <h2 id="settings-lyrics">Lyrics</h2>
        <ProviderList providers={settings.lyricsProviders} onChange={(lyricsProviders) => onChange({ lyricsProviders })} />
        <MusixmatchToken nativeAvailable={nativeAvailable} />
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

/** Lyric sources in the order they are preferred; each can be switched off. */
export function ProviderList({ providers, onChange }: { providers: ProviderSetting[]; onChange: (next: ProviderSetting[]) => void }) {
  const move = (index: number, step: -1 | 1) => {
    const next = providers.slice();
    const [entry] = next.splice(index, 1);
    next.splice(index + step, 0, entry);
    onChange(next);
  };
  const toggle = (index: number) => onChange(providers.map((p, i) => (i === index ? { ...p, on: !p.on } : p)));
  return (
    <ol className="provider-list" aria-label="Lyrics sources, first to last">
      {providers.map((provider, index) => (
        <li key={provider.name} data-off={!provider.on || undefined}>
          <span className="provider-rank tabular">{index + 1}</span>
          <label className="switch">
            <input type="checkbox" role="switch" checked={provider.on} onChange={() => toggle(index)} />
            <span>{provider.name}</span>
          </label>
          <span className="provider-move">
            <button type="button" className="ghost-icon" aria-label={`Move ${provider.name} up`} disabled={index === 0}
              onClick={() => move(index, -1)}><Icon name="arrow-up" /></button>
            <button type="button" className="ghost-icon" aria-label={`Move ${provider.name} down`} disabled={index === providers.length - 1}
              onClick={() => move(index, 1)}><Icon name="arrow-down" /></button>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Musixmatch only gives real lyrics to a signed-in user token. It is kept in the OS credential store. */
function MusixmatchToken({ nativeAvailable }: { nativeAvailable: boolean }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    void musixmatchTokenSaved().then((found) => { if (active) setSaved(found); });
    return () => { active = false; };
  }, [nativeAvailable]);

  const store = (token: string | null) => {
    setBusy(true);
    setError(null);
    saveMusixmatchToken(token).then((found) => { setSaved(found); setValue(''); }, (failure: unknown) => {
      setError(failure instanceof Error ? failure.message : 'Could not save the token');
    }).finally(() => setBusy(false));
  };

  return (
    <form className="token-row" onSubmit={(event) => { event.preventDefault(); if (value.trim()) store(value.trim()); }}>
      <label htmlFor="musixmatch-token">Musixmatch token</label>
      {saved ? (
        <div className="token-saved">
          <span><Icon name="check" />Saved</span>
          <button type="button" onClick={() => store(null)} disabled={busy}>Remove</button>
        </div>
      ) : (
        <div className="token-input">
          <input id="musixmatch-token" type="password" autoComplete="off" spellCheck={false} value={value}
            placeholder="Paste a user token" maxLength={200} disabled={!nativeAvailable || busy}
            onChange={(event) => setValue(event.target.value)} />
          <button type="submit" disabled={!value.trim() || busy}>Save</button>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  );
}
