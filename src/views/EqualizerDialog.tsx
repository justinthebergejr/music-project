import { EQ_BANDS } from '../core/audio/AudioEngine';
import { EQ_LIMIT_DB, EQ_PRESETS, type Settings } from '../core/settings/settings';
import { Dialog } from './Dialog';
import { SelectMenu } from './media';

const bandLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

/** Ten-band equalizer: presets, per-band sliders, on/off. Changes apply as you drag. */
export function EqualizerDialog({ settings, onChange, onClose }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void; onClose: () => void;
}) {
  const gains = settings.eqGains;
  const setBand = (index: number, db: number) =>
    onChange({ eqGains: gains.map((value, i) => (i === index ? db : value)), eqPreset: null, eqOn: true });
  return (
    <Dialog title="Equalizer" onClose={onClose} wide
      actions={<>
        <button type="button" className="button-tonal" onClick={() => onChange({ eqGains: EQ_PRESETS.Flat.slice(), eqPreset: 'Flat' })}>Reset</button>
        <button type="button" className="button-accent" onClick={onClose}>Done</button>
      </>}>
      <div className="eq-dialog">
        <div className="eq-toolbar">
          <SelectMenu label="Preset" value={settings.eqPreset ?? 'Custom'}
            options={[...Object.keys(EQ_PRESETS), ...(settings.eqPreset ? [] : ['Custom'])].map((name) => ({ value: name, label: name }))}
            onChange={(name) => { if (name in EQ_PRESETS) onChange({ eqGains: EQ_PRESETS[name].slice(), eqPreset: name, eqOn: true }); }} />
          <span className="eq-toggle">
            <span>{settings.eqOn ? 'On' : 'Off'}</span>
            <label className="switch">
              <input type="checkbox" role="switch" aria-label="Equalizer on" checked={settings.eqOn}
                onChange={(event) => onChange({ eqOn: event.target.checked })} />
            </label>
          </span>
        </div>
        <div className="eq-bands" data-off={!settings.eqOn || undefined}>
          {EQ_BANDS.map((hz, index) => (
            <label key={hz} className="eq-band">
              <span className="eq-value">{gains[index] > 0 ? '+' : ''}{gains[index]}</span>
              <input type="range" min={-EQ_LIMIT_DB} max={EQ_LIMIT_DB} step={0.5} value={gains[index]}
                aria-label={`${bandLabel(hz)} Hz`} onChange={(event) => setBand(index, Number(event.target.value))}
                onDoubleClick={() => setBand(index, 0)} />
              <span className="eq-hz">{bandLabel(hz)}</span>
            </label>
          ))}
        </div>
        <p className="settings-note eq-note">Double-click a slider to reset it. ±{EQ_LIMIT_DB} dB per band.</p>
      </div>
    </Dialog>
  );
}
