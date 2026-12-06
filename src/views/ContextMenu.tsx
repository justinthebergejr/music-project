import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';

export interface MenuEntry { label: string; icon: IconName; onSelect: () => void; disabled?: boolean; danger?: boolean }
export type MenuGroup = MenuEntry[];
export interface MenuRequest { x: number; y: number; label: string; groups: MenuGroup[] }

/** One floating menu for right-click and "More" buttons. Keyboard and outside-click close it. */
export function ContextMenu({ request, onClose }: { request: MenuRequest | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!request || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(request.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(request.y, window.innerHeight - height - 8)),
    });
    ref.current.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const close = (event: Event) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('wheel', close, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('wheel', close, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('keydown', key);
    };
  }, [request, onClose]);

  if (!request) return null;
  const move = (step: number) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + step + items.length) % items.length]?.focus();
  };
  return (
    <div ref={ref} className="context-menu" role="menu" aria-label={request.label} style={position}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
        if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
        if (event.key === 'Tab') onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}>
      {request.groups.filter((group) => group.length).map((group, index) => (
        <div className="menu-group" role="group" key={index}>
          {group.map((entry) => (
            <button key={entry.label} type="button" role="menuitem" disabled={entry.disabled}
              data-danger={entry.danger || undefined}
              onClick={() => { onClose(); entry.onSelect(); }}>
              <Icon name={entry.icon} /><span>{entry.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
