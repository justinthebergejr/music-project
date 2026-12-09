import { useState } from 'react';
import { NAME_MAX, cleanName } from '../core/settings/settings';

/**
 * The display-name field. Typing stays local (settings trim every change, which would eat
 * the space between two names); the name is saved on Enter or when the field loses focus.
 */
export function NameInput({ id, value, placeholder, className, autoFocus, onSave, onSubmit }: {
  id: string;
  value: string;
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
  onSave: (name: string) => void;
  /** Enter pressed (after saving), e.g. to move on in setup. */
  onSubmit?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft === null) return;
    onSave(cleanName(draft));
    setDraft(null);
  };
  return (
    <input id={id} className={className} value={draft ?? value} maxLength={NAME_MAX} placeholder={placeholder}
      autoComplete="given-name" spellCheck={false} autoFocus={autoFocus}
      onChange={(event) => setDraft(event.target.value)} onBlur={save}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); save(); onSubmit?.(); } }} />
  );
}
