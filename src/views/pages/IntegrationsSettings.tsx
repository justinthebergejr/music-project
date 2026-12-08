import { openUrl } from '@tauri-apps/plugin-opener';
import { useEffect, useState, type ReactNode } from 'react';
import type { Settings } from '../../core/settings/settings';
import {
  lastfmBegin, lastfmFinish, lastfmSetKeys, lastfmSignOut, lastfmStatus, type LastfmStatus,
} from '../../features/integrations/integrations';

function Row({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text"><span>{title}</span>{hint && <small>{hint}</small>}</div>
      {children}
    </div>
  );
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

const open = (url: string) => { void openUrl(url).catch(() => window.open(url, '_blank')); };

/** Discord Rich Presence and Last.fm. Keys and sessions stay in the OS credential store. */
export function IntegrationsSection({ settings, onChange, nativeAvailable }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void; nativeAvailable: boolean;
}) {
  const [appId, setAppId] = useState(settings.discordAppId);
  const [status, setStatus] = useState<LastfmStatus | null>(null);
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!nativeAvailable) return;
    lastfmStatus().then(setStatus, () => undefined);
  }, [nativeAvailable]);

  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    work().catch((error: unknown) => setMessage(error instanceof Error ? error.message : String(error))).finally(() => setBusy(false));
  };
  const validId = /^\d{17,24}$/u.test(appId.trim());

  return (
    <>
      <section className="settings-group" aria-label="Discord">
        <h3>Discord</h3>
        <div className="settings-card">
          <Row title="Show what you're listening to" hint="Your Discord status shows the song, artist and cover while Discord is open.">
            <Switch label="Discord status" checked={settings.discordRpc} disabled={!nativeAvailable || !settings.discordAppId}
              onChange={(discordRpc) => onChange({ discordRpc })} />
          </Row>
          <Row title="Application ID" hint={<>Discord shows your application's name, e.g. "Listening to Malice". Create one (free) at the{' '}
            <a href="https://discord.com/developers/applications" onClick={(event) => { event.preventDefault(); open('https://discord.com/developers/applications'); }}>Discord Developer Portal</a> and paste its ID.</>}>
            <div className="settings-inline">
              <input className="settings-input" inputMode="numeric" placeholder="123456789012345678" value={appId}
                onChange={(event) => setAppId(event.target.value.replace(/\D/gu, '').slice(0, 24))} aria-label="Discord application ID" />
              <button type="button" className="button-tonal" disabled={!validId || appId.trim() === settings.discordAppId}
                onClick={() => onChange({ discordAppId: appId.trim(), discordRpc: true })}>Save</button>
            </div>
          </Row>
        </div>
      </section>

      <section className="settings-group" aria-label="Last.fm">
        <h3>Last.fm</h3>
        <div className="settings-card">
          {status?.user ? (
            <>
              <Row title={`Signed in as ${status.user}`} hint="Scrobbles after half a song or 4 minutes, and shows Now Playing.">
                <button type="button" className="button-tonal" disabled={busy}
                  onClick={() => run(async () => { setStatus(await lastfmSignOut()); onChange({ lastfm: false }); })}>Sign out</button>
              </Row>
              <Row title="Scrobble" hint="Send what you play to your Last.fm profile.">
                <Switch label="Scrobble to Last.fm" checked={settings.lastfm} onChange={(lastfm) => onChange({ lastfm })} />
              </Row>
            </>
          ) : status?.hasKeys ? (
            <Row title="Connect your Last.fm account" hint={token ? 'Approve Malice on the page that opened, then finish here.' : 'Opens Last.fm in your browser to approve Malice.'}>
              {token ? (
                <button type="button" className="button-accent" disabled={busy}
                  onClick={() => run(async () => { const next = await lastfmFinish(token); setStatus(next); setToken(null); if (next.user) onChange({ lastfm: true }); })}>
                  Finish</button>
              ) : (
                <button type="button" className="button-accent" disabled={busy || !nativeAvailable}
                  onClick={() => run(async () => { const [url, next] = await lastfmBegin(); setToken(next); open(url); })}>Connect</button>
              )}
              <button type="button" className="button-tonal" disabled={busy}
                onClick={() => run(async () => { setStatus(await lastfmSetKeys(null, null)); setToken(null); })}>Remove keys</button>
            </Row>
          ) : (
            <Row title="API account" hint={<>Last.fm needs an API key and shared secret.{' '}
              <a href="https://www.last.fm/api/account/create" onClick={(event) => { event.preventDefault(); open('https://www.last.fm/api/account/create'); }}>Create one</a>,
              {' '}then paste both here. They're kept in your system's credential store.</>}>
              <div className="settings-inline settings-inline-stack">
                <input className="settings-input" placeholder="API key" value={key} onChange={(event) => setKey(event.target.value.trim())} aria-label="Last.fm API key" />
                <input className="settings-input" placeholder="Shared secret" type="password" value={secret}
                  onChange={(event) => setSecret(event.target.value.trim())} aria-label="Last.fm shared secret" />
                <button type="button" className="button-tonal" disabled={busy || key.length !== 32 || secret.length !== 32 || !nativeAvailable}
                  onClick={() => run(async () => { setStatus(await lastfmSetKeys(key, secret)); setKey(''); setSecret(''); })}>Save</button>
              </div>
            </Row>
          )}
          {message && <p className="settings-note settings-error" role="alert">{message}</p>}
        </div>
      </section>
    </>
  );
}
