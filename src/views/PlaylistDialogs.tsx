import { useState } from 'react';
import type { MusicItem } from '../core/music/types';
import { MAX_PLAYLIST_DESCRIPTION, MAX_PLAYLIST_TITLE, type Privacy } from '../core/platform/accountActions';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Artwork, LikedArt } from './media';

export interface PlaylistFields { title: string; description: string; privacy: Privacy }

const PRIVACY: { value: Privacy; label: string }[] = [
  { value: 'PRIVATE', label: 'Private' },
  { value: 'UNLISTED', label: 'Unlisted' },
  { value: 'PUBLIC', label: 'Public' },
];

/** New playlist, or the details of one the account owns. */
export function PlaylistForm({ mode, initial, onCancel, onSave, onOpenCover }: {
  mode: 'create' | 'edit';
  initial?: Partial<PlaylistFields>;
  onCancel: () => void;
  onSave: (fields: PlaylistFields) => Promise<void>;
  /** Opens the playlist on YouTube Music, where a custom cover can be uploaded. */
  onOpenCover?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [privacy, setPrivacy] = useState<Privacy>(initial?.privacy ?? 'PRIVATE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = title.trim().length > 0 && !busy;

  const save = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    onSave({ title: title.trim(), description: description.trim(), privacy }).catch((failure: unknown) => {
      setBusy(false);
      setError(failure instanceof Error ? failure.message : 'Playlist not updated');
    });
  };

  return (
    <Dialog title={mode === 'create' ? 'New playlist' : 'Edit details'} onClose={onCancel} onSubmit={save} busy={busy}
      actions={<>
        <button type="button" className="button-tonal" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="button-accent" disabled={!ready}>
          {busy && <span className="inline-spinner" aria-hidden="true" />}{mode === 'create' ? 'Create' : 'Save'}
        </button>
      </>}>
      <label className="field">
        <span>Name</span>
        <input value={title} maxLength={MAX_PLAYLIST_TITLE} onChange={(event) => setTitle(event.target.value)} required />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea value={description} maxLength={MAX_PLAYLIST_DESCRIPTION} rows={3}
          onChange={(event) => setDescription(event.target.value)} />
      </label>
      <fieldset className="field">
        <legend>Visibility</legend>
        <div className="segmented" role="radiogroup" aria-label="Visibility">
          {PRIVACY.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={privacy === option.value}
              aria-selected={privacy === option.value} onClick={() => setPrivacy(option.value)}>{option.label}</button>
          ))}
        </div>
      </fieldset>
      {onOpenCover && (
        <button type="button" className="field-link" onClick={onOpenCover}>
          <Icon name="external" />Change cover on YouTube Music
        </button>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}

/** Pick one of the account's playlists for a song, or start a new one with it. */
export function AddToPlaylist({ songTitle, playlists, loading, onPick, onNew, onClose }: {
  songTitle: string;
  playlists: MusicItem[];
  loading: boolean;
  onPick: (playlist: MusicItem) => Promise<void>;
  onNew: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const shown = playlists.filter((p) => p.id !== 'LM' && p.title.toLowerCase().includes(filter.trim().toLowerCase()));

  const pick = (playlist: MusicItem) => {
    setBusy(playlist.id);
    setError(null);
    onPick(playlist).catch((failure: unknown) => {
      setBusy(null);
      setError(failure instanceof Error && failure.message === 'Playlist not updated'
        ? 'That playlist cannot be changed from this account' : 'Could not add to playlist');
    });
  };

  return (
    <Dialog title="Add to playlist" onClose={onClose} busy={busy !== null}
      actions={<button type="button" className="button-tonal" onClick={onClose} disabled={busy !== null}>Cancel</button>}>
      <p className="dialog-subject">{songTitle}</p>
      {playlists.length > 6 && (
        <input className="dialog-filter" type="search" placeholder="Find a playlist" aria-label="Find a playlist"
          value={filter} onChange={(event) => setFilter(event.target.value)} />
      )}
      <ul className="playlist-picker" aria-label="Playlists">
        <li>
          <button type="button" onClick={onNew} disabled={busy !== null}>
            <span className="picker-new"><Icon name="plus" /></span><span className="row-title">New playlist</span>
          </button>
        </li>
        {shown.map((playlist) => (
          <li key={playlist.id}>
            <button type="button" onClick={() => pick(playlist)} disabled={busy !== null}>
              {playlist.id === 'LM' ? <LikedArt /> : <Artwork url={playlist.artUrl} icon="list" />}
              <span className="title-stack">
                <span className="row-title">{playlist.title}</span>
                {playlist.artist && <span className="row-subtitle">{playlist.artist}</span>}
              </span>
              {busy === playlist.id && <span className="inline-spinner" aria-label="Adding" />}
            </button>
          </li>
        ))}
      </ul>
      {loading && <p className="view-status">Loading playlists…</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}

export function ConfirmDialog({ title, detail, confirm, onConfirm, onCancel }: {
  title: string; detail: string; confirm: string; onConfirm: () => Promise<void>; onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    setBusy(true);
    setError(null);
    onConfirm().catch((failure: unknown) => {
      setBusy(false);
      setError(failure instanceof Error ? failure.message : 'Something went wrong');
    });
  };
  return (
    <Dialog title={title} onClose={onCancel} onSubmit={run} busy={busy}
      actions={<>
        <button type="button" className="button-tonal" onClick={onCancel} disabled={busy} data-autofocus>Cancel</button>
        <button type="submit" className="button-danger" disabled={busy}>
          {busy && <span className="inline-spinner" aria-hidden="true" />}{confirm}
        </button>
      </>}>
      <p className="dialog-detail">{detail}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}
