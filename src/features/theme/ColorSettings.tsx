import React, { useState, useEffect } from 'react';
import './color-settings.css';

export type ColorScheme = 'default' | 'custom' | 'coverArt';

interface ColorSettingsProps {
  onColorSchemeChange?: (scheme: ColorScheme, customColor?: string) => void;
}

export const ColorSettings: React.FC<ColorSettingsProps> = ({ onColorSchemeChange }) => {
  const [colorScheme, setColorScheme] = useState<ColorScheme>(() => {
    return (localStorage.getItem('malice:color-scheme') as ColorScheme) || 'default';
  });
  
  const [customColor, setCustomColor] = useState<string>(() => {
    return localStorage.getItem('malice:custom-color') || '#FF664D';
  });

  useEffect(() => {
    // Persist to localStorage
    localStorage.setItem('malice:color-scheme', colorScheme);
    if (colorScheme === 'custom') {
      localStorage.setItem('malice:custom-color', customColor);
    }
    
    // Apply colors immediately
    applyColorScheme(colorScheme, customColor);
    
    // Notify parent
    if (onColorSchemeChange) {
      onColorSchemeChange(colorScheme, colorScheme === 'custom' ? customColor : undefined);
    }
  }, [colorScheme, customColor, onColorSchemeChange]);

  const handleColorSchemeChange = (scheme: ColorScheme) => {
    setColorScheme(scheme);
  };

  const handleCustomColorChange = (color: string) => {
    setCustomColor(color);
  };

  return (
    <div className="color-settings">
      <h3>Color Theme</h3>
      
      <div className="color-options">
        {/* Malice Default */}
        <label className={`color-option ${colorScheme === 'default' ? 'selected' : ''}`}>
          <input
            type="radio"
            name="colorScheme"
            value="default"
            checked={colorScheme === 'default'}
            onChange={() => handleColorSchemeChange('default')}
          />
          <div className="option-content">
            <div className="option-title">Malice Default</div>
            <div className="option-description">Warm grays with coral accents</div>
            <div className="color-preview">
              <div className="preview-swatch" style={{ backgroundColor: '#FF664D' }} />
            </div>
          </div>
        </label>

        {/* Custom Color */}
        <label className={`color-option ${colorScheme === 'custom' ? 'selected' : ''}`}>
          <input
            type="radio"
            name="colorScheme"
            value="custom"
            checked={colorScheme === 'custom'}
            onChange={() => handleColorSchemeChange('custom')}
          />
          <div className="option-content">
            <div className="option-title">Custom Color</div>
            <div className="option-description">Pick any brand color</div>
            {colorScheme === 'custom' && (
              <div className="color-picker-row">
                <input
                  type="color"
                  value={customColor}
                  onChange={(e) => handleCustomColorChange(e.target.value)}
                  className="color-picker"
                />
                <span className="color-value">{customColor}</span>
              </div>
            )}
            <div className="color-preview">
              <div className="preview-swatch" style={{ backgroundColor: customColor }} />
            </div>
          </div>
        </label>

        {/* Cover Art Inspired */}
        <label className={`color-option ${colorScheme === 'coverArt' ? 'selected' : ''}`}>
          <input
            type="radio"
            name="colorScheme"
            value="coverArt"
            checked={colorScheme === 'coverArt'}
            onChange={() => handleColorSchemeChange('coverArt')}
          />
          <div className="option-content">
            <div className="option-title">Cover Art Inspired</div>
            <div className="option-description">Colors change with each song</div>
            <div className="color-note">Uses artwork palette extraction</div>
            <div className="color-preview gradient-preview">
              <div className="preview-gradient" />
            </div>
          </div>
        </label>
      </div>
    </div>
  );
};

function applyColorScheme(scheme: ColorScheme, customColor: string) {
  const root = document.documentElement;
  
  if (scheme === 'custom' && customColor) {
    root.style.setProperty('--accent', customColor);
    // Optionally set other variants
    root.style.removeProperty('--accent-soft');
    root.style.removeProperty('--accent-row');
  } else {
    // Default coral palette
    root.style.setProperty('--accent', '#FF664D');
    root.style.setProperty('--on-accent', '#20120E');
    root.style.setProperty('--accent-soft', '#49302F');
  }
}
