import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * A small modal: Escape or the backdrop closes it, focus starts on the first field and
 * returns to whatever opened it. Rendered inside the shell so it uses the app's accent.
 */
export function Dialog({ title, onClose, children, actions, onSubmit, busy = false, wide = false }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions: ReactNode;
  onSubmit?: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const box = useRef<HTMLFormElement>(null);
  const opener = useRef<Element | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    opener.current = document.activeElement;
    const first = box.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select, button[data-autofocus]')
      ?? box.current?.querySelector<HTMLElement>('button');
    first?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) { event.stopPropagation(); closeRef.current(); }
      if (event.key !== 'Tab' || !box.current) return;
      // Keep Tab inside the dialog.
      const focusable = [...box.current.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href]')]
        .filter((element) => !element.hasAttribute('disabled'));
      if (!focusable.length) return;
      const [head, tail] = [focusable[0], focusable[focusable.length - 1]];
      if (event.shiftKey && document.activeElement === head) { event.preventDefault(); tail.focus(); }
      else if (!event.shiftKey && document.activeElement === tail) { event.preventDefault(); head.focus(); }
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) onSubmit?.();
  };

  return createPortal(
    <div className="dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form ref={box} className="dialog" data-wide={wide || undefined} role="dialog" aria-modal="true"
        aria-labelledby="dialog-title" onSubmit={submit} aria-busy={busy || undefined}>
        <h2 id="dialog-title">{title}</h2>
        <div className="dialog-body">{children}</div>
        <div className="dialog-actions">{actions}</div>
      </form>
    </div>,
    document.querySelector('.product-shell') ?? document.body,
  );
}
