import { useEffect, useState, type ReactNode } from 'react';
import type { AccountPhase, AccountProfile } from '../../core/platform/account';
import { musixmatchTokenSaved, saveMusixmatchToken } from '../../core/platform/accountActions';
import { cacheStats } from '../../core/platform/cache';
import {
  CACHE_SIZES_MB, CROSSFADES, SPEEDS, UI_SCALES, VISUALIZERS, type LyricsProvider, type ProviderSetting, type Settings,
  type VisualizerStyle,
} from '../../core/settings/settings';
import { EqualizerDialog } from '../EqualizerDialog';
import { IntegrationsSection } from './IntegrationsSettings';
import { openSoundSettings } from '../../features/integrations/integrations';
import { customPalette } from '../../core/theme/tokens';
import { Icon, type IconName } from '../Icon';
import { Artwork, Segmented, SelectMenu } from '../media';

type Section = 'playback' | 'audio' | 'lyrics' | 'appearance' | 'immersive' | 'integrations' | 'account';

const SECTIONS: { id: Section; label: string; icon: IconName }[] = [
  { id: 'playback', label: 'Playback', icon: 'play' },
  { id: 'audio', label: 'Sound', icon: 'sliders' },
  { id: 'lyrics', label: 'Lyrics', icon: 'lyrics' },
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'immersive', label: 'Immersive', icon: 'immersive' },
  { id: 'integrations', label: 'Integrations', icon: 'plug' },
  { id: 'account', label: 'Account & about', icon: 'user' },
];

const VISUALIZER_LABELS: Record<VisualizerStyle, string> = {
  off: 'Off', bars: 'Bars', wave: 'Waveform', radial: 'Radial', particles: 'Particles',
};

const ACCENTS = ['#ff664d', '#8b5cf6', '#2a9d8f', '#e0a030', '#e0336b'];

const PROVIDER_INFO: Record<LyricsProvider, { sync: 'Word' | 'Line'; hint: string }> = {
  BiniLyrics: { sync: 'Word', hint: 'Word-by-word, best quality' },
  Musixmatch: { sync: 'Word', hint: 'Needs your own token (below)' },
  Unison: { sync: 'Line', hint: 'Line or word timing, when it has the song' },
  LRCLIB: { sync: 'Line', hint: 'Open database, line-by-line' },
  BetterLyrics: { sync: 'Word', hint: 'Word timing, TTML' },
  SimpMusic: { sync: 'Line', hint: 'Matched to the exact YouTube video' },
};

export function speedLabel(rate: number): string {
  return `${rate.toString()}×`;
}

function sizeLabel(bytesOrMb: number, unit: 'mb' | 'bytes' = 'mb'): string {
  const mb = unit === 'mb' ? bytesOrMb : bytesOrMb / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB` : `${Math.round(mb)} MB`;
}

/** One settings row: a title, an optional one-line hint, and its control on the right. */
function Row({ title, hint, children, htmlFor }: { title: string; hint?: string; children?: ReactNode; htmlFor?: string }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        {htmlFor ? <label htmlFor={htmlFor}>{title}</label> : <span>{title}</span>}
        {hint && <small>{hint}</small>}
      </div>
      {children}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="settings-group" aria-label={label}>
      <h3>{label}</h3>
      <div className="settings-card">{children}</div>
    </section>
  );
}

export interface SettingsPageProps {
  phase: AccountPhase; profile: AccountProfile | null; busy: boolean; nativeAvailable: boolean;
  onConnect: () => void; onDisconnect: () => void;
  settings: Settings; onChange: (patch: Partial<Settings>) => void; onRunSetup: () => void;
  navExpanded: boolean; onNavExpanded: (expanded: boolean) => void;
  toolchainVersion: string | null; onUpdateToolchain: () => void;
  onClearCache: () => Promise<void>;
  appVersion: string | null;
  visualizer: ReactNode; equalizer: ReactNode; source: ReactNode; diagnostics: ReactNode;
}

/** Settings, in four sections with their own sub-navigation. */
export function SettingsPage(props: SettingsPageProps) {
  const [section, setSection] = useState<Section>('playback');
  const current = SECTIONS.find((entry) => entry.id === section)!;
  return (
    <div className="page settings-page">
      <nav className="settings-nav" aria-label="Settings sections">
        <h1>Settings</h1>
        {SECTIONS.map((entry) => (
          <button key={entry.id} type="button" aria-current={entry.id === section ? 'page' : undefined}
            onClick={() => setSection(entry.id)}><Icon name={entry.icon} />{entry.label}</button>
        ))}
      </nav>
      <div className="settings-content" key={section}>
        <header className="settings-header"><h2>{current.label}</h2></header>
        {section === 'playback' && <PlaybackSection {...props} />}
        {section === 'audio' && <AudioSection {...props} />}
        {section === 'lyrics' && <LyricsSection {...props} />}
        {section === 'appearance' && <AppearanceSection {...props} />}
        {section === 'immersive' && <ImmersiveSection {...props} />}
        {section === 'integrations' && <IntegrationsSection settings={props.settings} onChange={props.onChange} nativeAvailable={props.nativeAvailable} />}
        {section === 'account' && <AccountSection {...props} />}
      </div>
    </div>
  );
}

function PlaybackSection({ settings, onChange }: SettingsPageProps) {
  return (
    <>
      <Group label="Transitions">
        <Row title="Crossfade" hint="Blend the end of each song into the next.">
          <SelectMenu label="Crossfade" value={String(settings.crossfadeSec)}
            options={CROSSFADES.map((sec) => ({ value: String(sec), label: sec === 0 ? 'Off' : `${sec} s` }))}
            onChange={(value) => onChange({ crossfadeSec: Number(value) })} />
        </Row>
        <Row title="Gapless playback" hint={settings.crossfadeSec > 0 ? 'Crossfade already joins songs.' : 'Start the next song the instant this one ends, for live albums and mixes.'}>
          <Switch label="Gapless playback" checked={settings.gapless} onChange={(gapless) => onChange({ gapless })} />
        </Row>
      </Group>
      <Group label="Queue">
        <Row title="Autoplay similar songs" hint="When the queue ends, keep going with songs like the last one.">
          <Switch label="Autoplay similar songs" checked={settings.autoplay} onChange={(autoplay) => onChange({ autoplay })} />
        </Row>
        <Row title="Speed" hint="Pitch is kept. Music videos follow.">
          <SelectMenu label="Playback speed" value={String(settings.playbackRate)}
            options={SPEEDS.map((rate) => ({ value: String(rate), label: speedLabel(rate) }))}
            onChange={(value) => onChange({ playbackRate: Number(value) })} />
        </Row>
      </Group>
    </>
  );
}

function AudioSection({ settings, onChange, nativeAvailable }: SettingsPageProps) {
  const [eqOpen, setEqOpen] = useState(false);
  return (
    <>
      <Group label="Output">
        <Row title="Output device" hint="Malice plays through the system output. Pick the speaker or headphones in your system's Sound settings.">
          <button type="button" className="button-tonal" disabled={!nativeAvailable}
            onClick={() => void openSoundSettings().catch(() => undefined)}>Sound settings</button>
        </Row>
        <Row title="Normalize volume" hint="Keep every song at a similar loudness.">
          <Switch label="Normalize volume" checked={settings.normalize} onChange={(normalize) => onChange({ normalize })} />
        </Row>
      </Group>
      <Group label="Equalizer">
        <Row title="Equalizer" hint={settings.eqOn ? `${settings.eqPreset ?? 'Custom'} · ten bands` : 'Off'}>
          <Switch label="Equalizer on" checked={settings.eqOn} onChange={(eqOn) => onChange({ eqOn })} />
          <button type="button" className="button-tonal" onClick={() => setEqOpen(true)}>Open equalizer</button>
        </Row>
      </Group>
      {eqOpen && <EqualizerDialog settings={settings} onChange={onChange} onClose={() => setEqOpen(false)} />}
    </>
  );
}

function ImmersiveSection({ settings, onChange }: SettingsPageProps) {
  return (
    <>
      <Group label="Immersive mode">
        <p className="settings-note">Theater for songs: big artwork, lyrics and a visualizer that moves with the music. Open it from the player's Theater button.</p>
        <div className="visualizer-picker" role="radiogroup" aria-label="Visualizer">
          {VISUALIZERS.map((style) => (
            <button key={style} type="button" role="radio" aria-checked={settings.visualizer === style}
              className="visualizer-choice" data-style={style} onClick={() => onChange({ visualizer: style })}>
              <span className="visualizer-thumb" aria-hidden="true"><VisualizerThumb style={style} /></span>
              <span>{VISUALIZER_LABELS[style]}</span>
            </button>
          ))}
        </div>
      </Group>
    </>
  );
}

/** A tiny still of each visualizer for the picker. */
function VisualizerThumb({ style }: { style: VisualizerStyle }) {
  const heights = [0.35, 0.6, 0.85, 0.55, 0.95, 0.7, 0.45, 0.8, 0.5, 0.3];
  if (style === 'off') return <svg viewBox="0 0 100 60"><circle cx="50" cy="30" r="14" className="thumb-dim" /></svg>;
  if (style === 'bars') {
    return <svg viewBox="0 0 100 60">{heights.map((h, i) => <rect key={i} x={6 + i * 9} y={56 - h * 48} width="6" height={h * 48} rx="2" />)}</svg>;
  }
  if (style === 'wave') return <svg viewBox="0 0 100 60"><path d="M2 30 C12 6 20 54 30 30 S48 8 58 30 S76 50 86 30 S96 18 98 30" /></svg>;
  if (style === 'radial') {
    return <svg viewBox="0 0 100 60">{heights.concat(heights).map((h, i) => {
      const a = (i / 20) * Math.PI * 2;
      const r1 = 12; const r2 = 12 + h * 14;
      return <line key={i} x1={50 + Math.cos(a) * r1} y1={30 + Math.sin(a) * r1} x2={50 + Math.cos(a) * r2} y2={30 + Math.sin(a) * r2} />;
    })}</svg>;
  }
  return <svg viewBox="0 0 100 60">{[[20, 18, 3], [35, 40, 2], [52, 22, 4], [66, 44, 2.5], [80, 16, 3], [44, 52, 2], [88, 38, 2]].map(([x, y, r], i) =>
    <circle key={i} cx={x} cy={y} r={r} />)}</svg>;
}

function LyricsSection({ settings, onChange, nativeAvailable }: SettingsPageProps) {
  return (
    <>
      <Group label="Sources">
        <p className="settings-note">Tried from top to bottom.</p>
        <ProviderList providers={settings.lyricsProviders} onChange={(lyricsProviders) => onChange({ lyricsProviders })} />
        <MusixmatchToken nativeAvailable={nativeAvailable} />
      </Group>
      <Group label="Display">
        <Row title="Word-by-word highlight" hint="Light up each word as it is sung, when available.">
          <Switch label="Word-by-word highlight" checked={settings.wordHighlight} onChange={(wordHighlight) => onChange({ wordHighlight })} />
        </Row>
        <Row title="Text size">
          <Segmented label="Lyrics text size" value={settings.lyricsSize} onChange={(lyricsSize) => onChange({ lyricsSize })}
            options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} />
        </Row>
      </Group>
    </>
  );
}

function AppearanceSection({ settings, onChange, navExpanded, onNavExpanded, onRunSetup }: SettingsPageProps) {
  const custom = customPalette(settings.customAccent);
  const accent = settings.colorScheme === 'default' ? ACCENTS[0] : custom.accent;
  const pick = (hex: string) => onChange(hex === ACCENTS[0]
    ? { colorScheme: 'default' } : { colorScheme: 'custom', customAccent: hex });
  return (
    <>
      <Group label="Theme">
        <Row title="Mode" hint="System follows your computer's light or dark setting.">
          <Segmented label="Theme mode" value={settings.theme} onChange={(theme) => onChange({ theme })}
            options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
        </Row>
        <Row title="Accent" hint={settings.colorScheme === 'artwork' ? 'Follows the playing cover and tints the whole app.' : 'One color for buttons, progress and highlights.'}>
          <Segmented label="Accent source" value={settings.colorScheme === 'artwork' ? 'artwork' : 'color'}
            onChange={(value) => onChange({ colorScheme: value === 'artwork' ? 'artwork' : accent !== ACCENTS[0] ? 'custom' : 'default' })}
            options={[{ value: 'artwork', label: 'Cover art' }, { value: 'color', label: 'Color' }]} />
        </Row>
        <Row title="Accent color" hint={settings.colorScheme === 'artwork' ? 'Used when Accent is set to Color.' : undefined}>
          <div className="swatch-row" role="radiogroup" aria-label="Accent color">
            {ACCENTS.map((hex) => (
              <button key={hex} type="button" role="radio" className="swatch-button" style={{ background: hex }}
                aria-label={hex === ACCENTS[0] ? 'Malice coral' : hex} aria-checked={settings.colorScheme !== 'artwork' && accent === hex}
                disabled={settings.colorScheme === 'artwork'} onClick={() => pick(hex)} />
            ))}
            <label className="swatch-custom" title="Custom color" data-on={settings.colorScheme === 'custom' && !ACCENTS.includes(accent) || undefined}>
              <input type="color" aria-label="Custom accent color" value={custom.accent} disabled={settings.colorScheme === 'artwork'}
                onChange={(event) => pick(event.target.value.toLowerCase())} />
              <Icon name="plus" />
            </label>
          </div>
        </Row>
        <Row title="Motion" hint="Reduced turns off slides, morphs and the lyric cascade.">
          <Segmented label="Motion" value={settings.motion} onChange={(motion) => onChange({ motion })}
            options={[{ value: 'system', label: 'System' }, { value: 'reduce', label: 'Reduced' }]} />
        </Row>
      </Group>
      <Group label="Layout">
        <Row title="Sidebar" hint="Click the m logo to switch.">
          <Segmented label="Sidebar" value={navExpanded ? 'expanded' : 'compact'} onChange={(value) => onNavExpanded(value === 'expanded')}
            options={[{ value: 'compact', label: 'Compact' }, { value: 'expanded', label: 'Expanded' }]} />
        </Row>
        <Row title="UI scale">
          <Segmented label="UI scale" value={String(settings.uiScale)} onChange={(value) => onChange({ uiScale: Number(value) })}
            options={UI_SCALES.map((scale) => ({ value: String(scale), label: `${Math.round(scale * 100)}%` }))} />
        </Row>
        <Row title="First-run setup" hint="Color scheme and sign-in, step by step.">
          <button type="button" className="button-tonal" onClick={onRunSetup}>Run again</button>
        </Row>
      </Group>
    </>
  );
}

function AccountSection(props: SettingsPageProps) {
  const { phase, profile, busy, nativeAvailable, onConnect, onDisconnect, settings, onChange,
    toolchainVersion, onUpdateToolchain, onClearCache, appVersion, source, diagnostics, visualizer, equalizer } = props;
  const [used, setUsed] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);
  useEffect(() => {
    if (!nativeAvailable) return;
    let active = true;
    cacheStats(settings.cacheMb * 1024 * 1024).then((stats) => { if (active) setUsed(stats.bytes); }, () => undefined);
    return () => { active = false; };
  }, [nativeAvailable, settings.cacheMb, clearing]);
  const connected = phase === 'connected';
  const initial = (profile?.name ?? '?').trim().charAt(0).toUpperCase();

  return (
    <>
      <Group label="Account">
        <div className="settings-row account-row">
          {profile?.photoUrl ? <Artwork url={profile.photoUrl} round icon="user" /> : <span className="account-initial">{connected ? initial : <Icon name="user" />}</span>}
          <div className="settings-row-text">
            <span>{!nativeAvailable ? 'Desktop app required' : connected ? (profile?.name ?? 'Signed in')
              : phase === 'connecting' ? 'Signing in…' : 'Not signed in'}</span>
            <small>{connected ? 'Signed in with YouTube Music' : 'Sign in for your library, likes and playlists'}</small>
          </div>
          {nativeAvailable && connected && <button type="button" className="button-tonal" onClick={onDisconnect} disabled={busy}>Sign out</button>}
          {nativeAvailable && phase === 'disconnected' && <button type="button" className="button-accent" onClick={onConnect} disabled={busy}>Sign in</button>}
        </div>
      </Group>
      <Group label="Storage">
        <Row title="Cache" hint={used === null ? 'Songs and music videos played recently.' : `${sizeLabel(used, 'bytes')} used by songs and videos.`}>
          <button type="button" className="button-tonal" disabled={!nativeAvailable || clearing || used === 0}
            onClick={() => { setClearing(true); void onClearCache().finally(() => setClearing(false)); }}>
            {clearing ? 'Clearing…' : 'Clear cache'}</button>
        </Row>
        <Row title="Cache limit">
          <SelectMenu label="Cache limit" value={String(settings.cacheMb)}
            options={CACHE_SIZES_MB.map((mb) => ({ value: String(mb), label: sizeLabel(mb) }))}
            onChange={(value) => onChange({ cacheMb: Number(value) })} />
        </Row>
      </Group>
      <Group label="About">
        <Row title="Malice" hint={appVersion ? `Version ${appVersion}` : undefined} />
        <Row title="yt-dlp" hint={toolchainVersion ? `Version ${toolchainVersion}` : 'Not installed yet'}>
          <button type="button" className="button-tonal" onClick={onUpdateToolchain} disabled={!nativeAvailable}>Update</button>
        </Row>
      </Group>
      <Group label="Advanced">
        <div className="settings-block">{source}</div>
        <div className="settings-block">{visualizer}</div>
        <div className="settings-block">{equalizer}</div>
        <div className="settings-block settings-diagnostics">{diagnostics}</div>
      </Group>
    </>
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
          <span className="provider-move">
            <button type="button" className="ghost-icon" aria-label={`Move ${provider.name} up`} disabled={index === 0}
              onClick={() => move(index, -1)}><Icon name="arrow-up" /></button>
            <button type="button" className="ghost-icon" aria-label={`Move ${provider.name} down`} disabled={index === providers.length - 1}
              onClick={() => move(index, 1)}><Icon name="arrow-down" /></button>
          </span>
          <span className="provider-rank tabular">{index + 1}</span>
          <div className="settings-row-text">
            <span>{provider.name}<em className="sync-badge">{PROVIDER_INFO[provider.name].sync}</em></span>
            <small>{PROVIDER_INFO[provider.name].hint}</small>
          </div>
          <Switch label={provider.name} checked={provider.on} onChange={() => toggle(index)} />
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
    <form className="settings-row token-row" onSubmit={(event) => { event.preventDefault(); if (value.trim()) store(value.trim()); }}>
      <div className="settings-row-text">
        <label htmlFor="musixmatch-token">Musixmatch token</label>
        <small>{saved ? 'Saved in your system keychain.' : 'Kept in your system keychain, never shown again.'}</small>
        {error && <small className="field-error" role="alert">{error}</small>}
      </div>
      {saved ? (
        <button type="button" className="button-tonal" onClick={() => store(null)} disabled={busy}>Remove</button>
      ) : (
        <div className="token-input">
          <input id="musixmatch-token" type="password" autoComplete="off" spellCheck={false} value={value}
            placeholder="Paste a user token" maxLength={200} disabled={!nativeAvailable || busy}
            onChange={(event) => setValue(event.target.value)} />
          <button type="submit" className="button-tonal" disabled={!value.trim() || busy}>Save</button>
        </div>
      )}
    </form>
  );
}
