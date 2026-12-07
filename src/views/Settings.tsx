import React, { useState, useRef } from 'react';
import '../styles/settings.css';

export interface SettingsState {
  // Lyrics
  lyricsProviderOrder: string[];
  lyricsEnabledProviders: Set<string>;
  musixmatchToken?: string;
  spotifyConnected: boolean;
  lyricsOffset: number;

  // Playback
  playbackSpeed: number;
  autoplay: boolean;
  shuffleByDefault: boolean;
  repeatMode: 'off' | 'playlist' | 'one';

  // Cache
  cacheMaxSize: number;
  removeOldest: boolean;
  keepCurrentSong: boolean;
  prioritizeRecent: boolean;

  // Appearance
  colorScheme: 'default' | 'custom' | 'coverArt';
  customColor?: string;
  theme: 'dark' | 'light' | 'system';
  fontSize: 'small' | 'normal' | 'large';
  reduceMotion: boolean;
  highContrast: boolean;

  // Account
  signedIn: boolean;
  username?: string;
}

interface SettingsProps {
  initialState: Partial<SettingsState>;
  onSave: (state: SettingsState) => void;
}

const DEFAULT_SETTINGS: SettingsState = {
  // Lyrics
  lyricsProviderOrder: [
    'spicy',
    'binibinilyrics',
    'musixmatch',
    'unison',
    'lrclib',
    'betterlyrics',
    'simpmusic',
  ],
  lyricsEnabledProviders: new Set([
    'binibinilyrics',
    'musixmatch',
    'unison',
    'lrclib',
    'betterlyrics',
    'simpmusic',
  ]),
  musixmatchToken: undefined,
  spotifyConnected: false,
  lyricsOffset: 0,

  // Playback
  playbackSpeed: 1.0,
  autoplay: true,
  shuffleByDefault: false,
  repeatMode: 'playlist',

  // Cache
  cacheMaxSize: 500,
  removeOldest: true,
  keepCurrentSong: true,
  prioritizeRecent: false,

  // Appearance
  colorScheme: 'default',
  customColor: '#FF664D',
  theme: 'dark',
  fontSize: 'normal',
  reduceMotion: false,
  highContrast: false,

  // Account
  signedIn: false,
  username: undefined,
};

export const Settings: React.FC<SettingsProps> = ({ initialState, onSave }) => {
  const [settings, setSettings] = useState<SettingsState>({
    ...DEFAULT_SETTINGS,
    ...initialState,
  });

  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    new Set(['lyrics', 'playback'])
  );

  const [tokenInput, setTokenInput] = useState(settings.musixmatchToken || '');
  const [showTokenInput, setShowTokenInput] = useState(false);

  const handleToggleSection = (section: string) => {
    const newExpanded = new Set(expandedSections);
    if (newExpanded.has(section)) {
      newExpanded.delete(section);
    } else {
      newExpanded.add(section);
    }
    setExpandedSections(newExpanded);
  };

  const handleSettingChange = (key: keyof SettingsState, value: any) => {
    setSettings((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleProviderToggle = (provider: string) => {
    const newEnabled = new Set(settings.lyricsEnabledProviders);
    if (newEnabled.has(provider)) {
      newEnabled.delete(provider);
    } else {
      newEnabled.add(provider);
    }
    setSettings((prev) => ({
      ...prev,
      lyricsEnabledProviders: newEnabled,
    }));
  };

  const handleSaveToken = () => {
    setSettings((prev) => ({
      ...prev,
      musixmatchToken: tokenInput || undefined,
    }));
    setShowTokenInput(false);
  };

  const handleSaveSettings = () => {
    onSave(settings);
  };

  const handleResetSettings = () => {
    if (window.confirm('Reset all settings to defaults? This cannot be undone.')) {
      setSettings(DEFAULT_SETTINGS);
    }
  };

  const getProviderLabel = (provider: string) => {
    const labels: Record<string, string> = {
      spicy: 'Spicy Lyrics',
      binibinilyrics: 'BiniLyrics',
      musixmatch: 'Musixmatch',
      unison: 'Unison',
      lrclib: 'LRCLIB',
      betterlyrics: 'BetterLyrics',
      simpmusic: 'SimpMusic',
    };
    return labels[provider] || provider;
  };

  return (
    <div className="settings-container">
      <div className="settings-header">
        <h1>Settings</h1>
        <p>Customize your Malice experience</p>
      </div>

      <div className="settings-content">
        {/* Lyrics & Providers Section */}
        <div className="settings-section">
          <div
            className="section-header"
            onClick={() => handleToggleSection('lyrics')}
            role="button"
            tabIndex={0}
          >
            <div className="section-title">
              <span className="section-icon">🎵</span>
              Lyrics & Providers
            </div>
            <span className={`section-toggle ${expandedSections.has('lyrics') ? 'expanded' : ''}`}>
              ▼
            </span>
          </div>

          {expandedSections.has('lyrics') && (
            <div className="section-body">
              <div className="settings-group">
                <label className="group-label">Provider Order</label>
                <p className="group-description">Drag to reorder. First match wins.</p>

                <div className="provider-list">
                  {settings.lyricsProviderOrder.map((provider) => (
                    <div key={provider} className="provider-item">
                      <span className="provider-drag">⋮⋮</span>
                      <span className="provider-name">{getProviderLabel(provider)}</span>
                      <div className="provider-controls">
                        <input
                          type="checkbox"
                          checked={settings.lyricsEnabledProviders.has(provider)}
                          onChange={() => handleProviderToggle(provider)}
                          className="provider-toggle"
                          aria-label={`Toggle ${getProviderLabel(provider)}`}
                        />
                        {provider === 'spicy' && (
                          <span className="provider-status">Needs Spotify</span>
                        )}
                        {provider === 'musixmatch' &&
                          settings.lyricsEnabledProviders.has(provider) && (
                            <span
                              className="provider-token"
                              onClick={() => setShowTokenInput(!showTokenInput)}
                            >
                              {settings.musixmatchToken ? '●●●●●●●●' : 'Add Token'}
                            </span>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                {showTokenInput && (
                  <div className="token-input-wrapper">
                    <input
                      type="password"
                      placeholder="Paste your Musixmatch desktop token..."
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      className="token-input"
                    />
                    <div className="token-buttons">
                      <button onClick={handleSaveToken} className="btn-secondary">
                        Save
                      </button>
                      <button
                        onClick={() => {
                          setShowTokenInput(false);
                          setTokenInput(settings.musixmatchToken || '');
                        }}
                        className="btn-secondary"
                      >
                        Cancel
                      </button>
                      {settings.musixmatchToken && (
                        <button
                          onClick={() => {
                            setSettings((prev) => ({
                              ...prev,
                              musixmatchToken: undefined,
                            }));
                            setTokenInput('');
                          }}
                          className="btn-danger"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="settings-group">
                <label className="group-label">Spotify Connection</label>
                <p className="group-description">
                  Unlocks Spicy Lyrics & Spotify Canvas support
                </p>
                <div className="spotify-status">
                  {settings.spotifyConnected ? (
                    <>
                      <span className="status-connected">✓ Connected to Spotify</span>
                      <button
                        onClick={() =>
                          handleSettingChange('spotifyConnected', false)
                        }
                        className="btn-secondary"
                      >
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() =>
                        handleSettingChange('spotifyConnected', true)
                      }
                      className="btn-secondary"
                    >
                      Connect Spotify
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-group">
                <label className="group-label">Lyrics Timing Offset</label>
                <p className="group-description">
                  Adjust for music videos with long intros
                </p>
                <div className="slider-wrapper">
                  <span className="slider-label">-5.0s</span>
                  <input
                    type="range"
                    min="-5"
                    max="10"
                    step="0.5"
                    value={settings.lyricsOffset}
                    onChange={(e) =>
                      handleSettingChange('lyricsOffset', parseFloat(e.target.value))
                    }
                    className="slider"
                  />
                  <span className="slider-label">+10.0s</span>
                </div>
                <p className="slider-value">Current: {settings.lyricsOffset.toFixed(1)}s</p>
              </div>
            </div>
          )}
        </div>

        {/* Playback Section */}
        <div className="settings-section">
          <div
            className="section-header"
            onClick={() => handleToggleSection('playback')}
            role="button"
            tabIndex={0}
          >
            <div className="section-title">
              <span className="section-icon">🎵</span>
              Playback
            </div>
            <span
              className={`section-toggle ${expandedSections.has('playback') ? 'expanded' : ''}`}
            >
              ▼
            </span>
          </div>

          {expandedSections.has('playback') && (
            <div className="section-body">
              <div className="settings-group">
                <label className="group-label">Playback Speed</label>
                <p className="group-description">Change speed without changing pitch</p>
                <div className="speed-buttons">
                  {[0.75, 1.0, 1.25, 1.5, 2.0].map((speed) => (
                    <button
                      key={speed}
                      onClick={() => handleSettingChange('playbackSpeed', speed)}
                      className={`speed-btn ${settings.playbackSpeed === speed ? 'active' : ''}`}
                    >
                      {speed}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.autoplay}
                    onChange={(e) => handleSettingChange('autoplay', e.target.checked)}
                  />
                  <span>Play next song when queue ends</span>
                </label>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.shuffleByDefault}
                    onChange={(e) =>
                      handleSettingChange('shuffleByDefault', e.target.checked)
                    }
                  />
                  <span>Shuffle by default</span>
                </label>
              </div>

              <div className="settings-group">
                <label className="group-label">Repeat Mode</label>
                <div className="radio-group">
                  {(['off', 'playlist', 'one'] as const).map((mode) => (
                    <label key={mode} className="radio-label">
                      <input
                        type="radio"
                        name="repeatMode"
                        value={mode}
                        checked={settings.repeatMode === mode}
                        onChange={(e) =>
                          handleSettingChange(
                            'repeatMode',
                            e.target.value as 'off' | 'playlist' | 'one'
                          )
                        }
                      />
                      <span className="radio-text">
                        {mode === 'off' && 'Off'}
                        {mode === 'playlist' && 'Playlist'}
                        {mode === 'one' && 'One Song'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Cache Section */}
        <div className="settings-section">
          <div
            className="section-header"
            onClick={() => handleToggleSection('cache')}
            role="button"
            tabIndex={0}
          >
            <div className="section-title">
              <span className="section-icon">💾</span>
              Cache & Storage
            </div>
            <span className={`section-toggle ${expandedSections.has('cache') ? 'expanded' : ''}`}>
              ▼
            </span>
          </div>

          {expandedSections.has('cache') && (
            <div className="section-body">
              <div className="settings-group">
                <label className="group-label">Cache Size</label>
                <div className="cache-info">
                  <span>Current: 450 MB / {settings.cacheMaxSize} MB</span>
                  <div className="progress-bar">
                    <div className="progress-fill" style={{ width: '90%' }} />
                  </div>
                  <span className="percentage">90%</span>
                </div>
                <div className="cache-buttons">
                  <button className="btn-secondary">Clear Cache</button>
                  <button className="btn-secondary">Configure...</button>
                </div>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.removeOldest}
                    onChange={(e) =>
                      handleSettingChange('removeOldest', e.target.checked)
                    }
                  />
                  <span>Remove oldest when cache is full</span>
                </label>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.keepCurrentSong}
                    onChange={(e) =>
                      handleSettingChange('keepCurrentSong', e.target.checked)
                    }
                  />
                  <span>Keep currently playing song</span>
                </label>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.prioritizeRecent}
                    onChange={(e) =>
                      handleSettingChange('prioritizeRecent', e.target.checked)
                    }
                  />
                  <span>Prioritize recently played</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Appearance Section */}
        <div className="settings-section">
          <div
            className="section-header"
            onClick={() => handleToggleSection('appearance')}
            role="button"
            tabIndex={0}
          >
            <div className="section-title">
              <span className="section-icon">🎨</span>
              Appearance
            </div>
            <span
              className={`section-toggle ${expandedSections.has('appearance') ? 'expanded' : ''}`}
            >
              ▼
            </span>
          </div>

          {expandedSections.has('appearance') && (
            <div className="section-body">
              <div className="settings-group">
                <label className="group-label">Color Scheme</label>
                <div className="radio-group">
                  {(['default', 'custom', 'coverArt'] as const).map((scheme) => (
                    <label key={scheme} className="radio-label">
                      <input
                        type="radio"
                        name="colorScheme"
                        value={scheme}
                        checked={settings.colorScheme === scheme}
                        onChange={() => handleSettingChange('colorScheme', scheme)}
                      />
                      <span className="radio-text">
                        {scheme === 'default' && 'Malice Default'}
                        {scheme === 'custom' && 'Custom Color'}
                        {scheme === 'coverArt' && 'Cover Art Inspired'}
                      </span>
                    </label>
                  ))}
                </div>
                {settings.colorScheme === 'custom' && (
                  <div className="color-picker-wrapper">
                    <input
                      type="color"
                      value={settings.customColor || '#FF664D'}
                      onChange={(e) =>
                        handleSettingChange('customColor', e.target.value)
                      }
                      className="color-picker"
                    />
                  </div>
                )}
              </div>

              <div className="settings-group">
                <label className="group-label">Theme</label>
                <div className="radio-group">
                  {(['dark', 'light', 'system'] as const).map((theme) => (
                    <label key={theme} className="radio-label">
                      <input
                        type="radio"
                        name="theme"
                        value={theme}
                        checked={settings.theme === theme}
                        onChange={() => handleSettingChange('theme', theme)}
                      />
                      <span className="radio-text">
                        {theme === 'dark' && 'Dark'}
                        {theme === 'light' && 'Light'}
                        {theme === 'system' && 'System'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="settings-group">
                <label className="group-label">Font Size</label>
                <div className="radio-group">
                  {(['small', 'normal', 'large'] as const).map((size) => (
                    <label key={size} className="radio-label">
                      <input
                        type="radio"
                        name="fontSize"
                        value={size}
                        checked={settings.fontSize === size}
                        onChange={() => handleSettingChange('fontSize', size)}
                      />
                      <span className="radio-text">
                        {size === 'small' && 'Small'}
                        {size === 'normal' && 'Normal'}
                        {size === 'large' && 'Large'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.reduceMotion}
                    onChange={(e) =>
                      handleSettingChange('reduceMotion', e.target.checked)
                    }
                  />
                  <span>Reduce motion (disable animations)</span>
                </label>
              </div>

              <div className="settings-group">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={settings.highContrast}
                    onChange={(e) =>
                      handleSettingChange('highContrast', e.target.checked)
                    }
                  />
                  <span>High contrast mode</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Advanced Section */}
        <div className="settings-section">
          <div
            className="section-header"
            onClick={() => handleToggleSection('advanced')}
            role="button"
            tabIndex={0}
          >
            <div className="section-title">
              <span className="section-icon">🔧</span>
              Advanced
            </div>
            <span
              className={`section-toggle ${expandedSections.has('advanced') ? 'expanded' : ''}`}
            >
              ▼
            </span>
          </div>

          {expandedSections.has('advanced') && (
            <div className="section-body">
              <div className="settings-group">
                <label className="group-label">Account</label>
                {settings.signedIn ? (
                  <>
                    <p>Logged in as: {settings.username}</p>
                    <button className="btn-danger">Sign Out of YouTube Music</button>
                  </>
                ) : (
                  <p>Not signed in</p>
                )}
              </div>

              <div className="settings-group">
                <label className="group-label">Session Location</label>
                <p className="mono-text">~/.malice/session.bin</p>
                <button className="btn-secondary">Show in Finder</button>
              </div>

              <div className="settings-group">
                <label className="group-label">Diagnostics</label>
                <div className="diagnostic-buttons">
                  <button className="btn-secondary">View Logs</button>
                  <button className="btn-secondary">Check for Updates</button>
                  <button className="btn-secondary">About Malice</button>
                </div>
              </div>

              <div className="settings-group danger-zone">
                <label className="group-label">Danger Zone</label>
                <button onClick={handleResetSettings} className="btn-danger">
                  Reset All Settings to Defaults
                </button>
                <p className="danger-note">This action cannot be undone.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="settings-footer">
        <button onClick={handleSaveSettings} className="btn-primary">
          Save Changes
        </button>
      </div>
    </div>
  );
};
