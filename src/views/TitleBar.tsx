import { useEffect, useRef, type ReactNode } from 'react';
import type { SearchFilter } from '../features/navigation/useNavigation';
import { closeWindow, customWindowControls, minimizeWindow, toggleMaximizeWindow } from '../core/platform/window';
import { Icon } from './Icon';
import { SelectMenu } from './media';

const FILTERS: { value: SearchFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'songs', label: 'Songs' },
  { value: 'artists', label: 'Artists' },
  { value: 'albums', label: 'Albums' },
  { value: 'playlists', label: 'Playlists' },
];

/** Window chrome: history, search, account, and (on Windows) the window buttons. */
export function TitleBar({ canBack, canForward, onBack, onForward, query, onQuery, filter, onFilter, onSubmit, account, busy }: {
  canBack: boolean; canForward: boolean; onBack: () => void; onForward: () => void;
  query: string; onQuery: (value: string) => void; filter: SearchFilter; onFilter: (value: SearchFilter) => void;
  onSubmit: () => void; account: ReactNode; busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  const shortcut = /Mac/u.test(navigator.userAgent) ? '⌘K' : 'Ctrl K';

  return (
    <header className="title-bar" data-tauri-drag-region>
      <div className="history-buttons">
        <button type="button" className="ghost-icon" aria-label="Back" onClick={onBack} disabled={!canBack}><Icon name="chevron-left" /></button>
        <button type="button" className="ghost-icon" aria-label="Forward" onClick={onForward} disabled={!canForward}><Icon name="chevron-right" /></button>
      </div>
      <form className="search-box" role="search" aria-busy={busy} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
        <Icon name="search" />
        <input ref={input} value={query} onChange={(event) => onQuery(event.target.value)} maxLength={500}
          placeholder="Search songs, artists, albums" aria-label="Search songs, artists, albums, or paste a YouTube link"
          spellCheck={false} autoComplete="off"
          onKeyDown={(event) => { if (event.key === 'Escape') input.current?.blur(); }} />
        <SelectMenu compact label="Search in" value={filter} onChange={onFilter} options={FILTERS} />
        <kbd aria-hidden="true">{shortcut}</kbd>
      </form>
      <div className="title-bar-end" data-tauri-drag-region>
        {account}
        {customWindowControls() && (
          <div className="window-controls">
            <button type="button" aria-label="Minimize" onClick={() => void minimizeWindow()}><Icon name="minimize" /></button>
            <button type="button" aria-label="Maximize" onClick={() => void toggleMaximizeWindow()}><Icon name="maximize" /></button>
            <button type="button" className="window-close" aria-label="Close" onClick={() => void closeWindow()}><Icon name="close" /></button>
          </div>
        )}
      </div>
    </header>
  );
}
