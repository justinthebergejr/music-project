import type { ReactNode } from 'react';
import type { ColorScheme } from '../core/settings/settings';
import { CORAL_PALETTE, customPalette } from '../core/theme/tokens';
import { Icon } from './Icon';

const PRESETS = ['#ff664d', '#ff4f7b', '#b46cff', '#5b8cff', '#2ec4b6', '#7bd389', '#ffc145', '#f3eeeb'];

/** The three schemes, with a color field for Custom. Used by Setup and Settings. */
export function ColorSchemePicker({ scheme, customAccent, onScheme, onCustomAccent }: {
  scheme: ColorScheme;
  customAccent: string;
  onScheme: (scheme: ColorScheme) => void;
  onCustomAccent: (hex: string) => void;
}) {
  const custom = customPalette(customAccent);
  const option = (value: ColorScheme, label: string, hint: string, swatch: ReactNode) => (
    <label className="scheme-option" data-selected={scheme === value || undefined}>
      <input type="radio" name="color-scheme" value={value} checked={scheme === value} onChange={() => onScheme(value)} />
      <span className="scheme-swatch" aria-hidden="true">{swatch}</span>
      <span className="title-stack">
        <span className="row-title">{label}</span>
        <span className="row-subtitle">{hint}</span>
      </span>
      {scheme === value && <Icon name="check" />}
    </label>
  );

  return (
    <div className="scheme-picker">
      <div className="scheme-options" role="radiogroup" aria-label="Color scheme">
        {option('default', 'Malice Default', 'Coral on warm gray',
          <span className="swatch-dot" style={{ background: CORAL_PALETTE.accent }} />)}
        {option('custom', 'Custom Color', 'Your own accent',
          <span className="swatch-dot" style={{ background: custom.accent }} />)}
        {option('artwork', 'Cover Art Inspired', 'From the playing cover, white when idle',
          <span className="swatch-cover"><span /><span /><span /><span /></span>)}
      </div>
      {scheme === 'custom' && (
        <div className="custom-accent">
          <div className="swatch-row" role="group" aria-label="Preset colors">
            {PRESETS.map((hex) => (
              <button key={hex} type="button" className="swatch-button" style={{ background: hex }}
                aria-label={`Use ${hex}`} aria-pressed={customAccent === hex} onClick={() => onCustomAccent(hex)} />
            ))}
          </div>
          <label className="color-field">
            <input type="color" value={customAccent} onChange={(event) => onCustomAccent(event.target.value.toLowerCase())} />
            <span className="tabular">{custom.accent.toUpperCase()}</span>
          </label>
        </div>
      )}
    </div>
  );
}
