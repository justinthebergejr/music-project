import React, { useState } from 'react';
import '../styles/setup.css';
import type { AccountPhase, AccountProfile } from '../core/platform/account';

export interface SetupState {
  colorScheme: 'default' | 'custom' | 'coverArt';
  customColor?: string;
  signedIn: boolean;
  completed: boolean;
}

interface SetupProps {
  onComplete: (state: SetupState) => void;
  account?: {
    phase: AccountPhase;
    busy: boolean;
    error: string | null;
    profile: AccountProfile | null;
  };
  onConnect?: () => void;
}

/**
 * First-run setup wizard for Malice
 * 
 * Color scheme options:
 * - Default: Shared coral/warm-gray tokens per design system
 * - Custom: User picks a brand color (applies to accent only)
 * - Cover Art Inspired: Uses Material 3 palette extraction from album artwork
 * 
 * Note: "Cover Art Inspired" uses the retained Material 3 infrastructure.
 * When enabled, colors derive from artwork using palette extraction.
 * When no artwork available, falls back to neutral silver tones.
 */
export const Setup: React.FC<SetupProps> = ({ onComplete, account, onConnect }) => {
  const [step, setStep] = useState<'welcome' | 'signin' | 'complete'>('welcome');
  const [colorScheme, setColorScheme] = useState<'default' | 'custom' | 'coverArt'>('default');
  const [customColor, setCustomColor] = useState<string>('#FF664D'); // Default coral
  const signedIn = account?.phase === 'connected';

  const handleColorSchemeChange = (scheme: 'default' | 'custom' | 'coverArt') => {
    setColorScheme(scheme);
  };

  const handleNext = () => {
    if (step === 'welcome') {
      setStep('signin');
    } else if (step === 'signin') {
      setStep('complete');
    }
  };

  const handleSkip = () => {
    if (step === 'welcome') {
      setStep('signin');
    } else if (step === 'signin') {
      setStep('complete');
    }
  };

  const handleBack = () => {
    if (step === 'signin') {
      setStep('welcome');
    }
  };

  const handleSignIn = async () => {
    // Call the real YouTube Music sign-in
    if (onConnect) {
      onConnect();
    }
  };

  const handleStartExploring = () => {
    const finalState: SetupState = {
      colorScheme,
      customColor: colorScheme === 'custom' ? customColor : undefined,
      signedIn,
      completed: true,
    };
    
    // Store setup completion in localStorage
    localStorage.setItem('malice:setup-complete', 'true');
    localStorage.setItem('malice:color-scheme', colorScheme);
    if (customColor && colorScheme === 'custom') {
      localStorage.setItem('malice:custom-color', customColor);
    }
    
    onComplete(finalState);
  };

  return (
    <div className="setup-container">
      {step === 'welcome' && (
        <div className="setup-screen">
          <div className="setup-content">
            <h1 className="setup-title">Welcome to Malice!</h1>
            <p className="setup-subtitle">🎵 A beautiful YouTube Music client</p>

            <div className="setup-section">
              <h2 className="setup-heading">Choose your color scheme</h2>

              <div className="color-option">
                <input
                  type="radio"
                  id="scheme-default"
                  name="colorScheme"
                  value="default"
                  checked={colorScheme === 'default'}
                  onChange={() => handleColorSchemeChange('default')}
                />
                <label htmlFor="scheme-default" className="color-label">
                  <div className="color-title">Malice Default</div>
                  <div className="color-description">Warm grays with coral accents</div>
                  <div className="color-preview default-preview">
                    <div className="preview-bg" />
                    <div className="preview-accent" style={{ backgroundColor: '#FF664D' }} />
                  </div>
                </label>
              </div>

              <div className="color-option">
                <input
                  type="radio"
                  id="scheme-custom"
                  name="colorScheme"
                  value="custom"
                  checked={colorScheme === 'custom'}
                  onChange={() => handleColorSchemeChange('custom')}
                />
                <label htmlFor="scheme-custom" className="color-label">
                  <div className="color-title">Custom Color</div>
                  <div className="color-description">Pick any brand color you love</div>
                  {colorScheme === 'custom' && (
                    <div className="color-picker-wrapper">
                      <input
                        type="color"
                        value={customColor}
                        onChange={(e) => setCustomColor(e.target.value)}
                        className="color-picker"
                      />
                      <span className="color-value">{customColor}</span>
                    </div>
                  )}
                  <div className="color-preview">
                    <div className="preview-bg" />
                    <div className="preview-accent" style={{ backgroundColor: customColor }} />
                  </div>
                </label>
              </div>

              <div className="color-option">
                <input
                  type="radio"
                  id="scheme-coverart"
                  name="colorScheme"
                  value="coverArt"
                  checked={colorScheme === 'coverArt'}
                  onChange={() => handleColorSchemeChange('coverArt')}
                />
                <label htmlFor="scheme-coverart" className="color-label">
                  <div className="color-title">Cover Art Inspired</div>
                  <div className="color-description">App color changes with every song</div>
                  <div className="color-note">Uses artwork palette extraction</div>
                  <div className="color-preview cover-preview">
                    <div className="preview-gradient" />
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div className="setup-buttons">
            <button className="btn btn-primary" onClick={handleNext}>
              Next →
            </button>
            <button className="btn btn-secondary" onClick={handleSkip}>
              Skip for now
            </button>
          </div>
        </div>
      )}

      {step === 'signin' && (
        <div className="setup-screen">
          <div className="setup-content">
            <h1 className="setup-title">Sign in to YouTube Music</h1>
            <p className="setup-subtitle">
              Access your library, playlists, liked songs, and more
            </p>

            <div className="setup-section signin-section">
              <ul className="benefits-list">
                <li>✓ View your YouTube Music library</li>
                <li>✓ Access your playlists</li>
                <li>✓ Save liked songs</li>
                <li>✓ Create new playlists</li>
                <li>✓ Follow artists</li>
                <li>✓ Synced with YouTube Music on mobile</li>
              </ul>

              {!signedIn ? (
                <>
                  <button className="btn btn-signin" onClick={handleSignIn} disabled={account?.busy}>
                    {account?.busy ? '🔐 Signing in...' : '🔐 Sign In with Google'}
                  </button>
                  {account?.error && <p style={{ color: '#dc3545', marginTop: '8px' }}>Error: {account.error}</p>}
                  <p className="security-note">
                    Your data is stored securely in OS Keychain and never sent anywhere except
                    to YouTube Music.
                  </p>
                </>
              ) : (
                <div className="signin-success">
                  <p className="signin-status">✓ Signed in as: {account?.profile?.name || 'User'}</p>
                </div>
              )}
            </div>
          </div>

          <div className="setup-buttons">
            <button className="btn btn-primary" onClick={handleNext}>
              Continue →
            </button>
            <button className="btn btn-secondary" onClick={handleSkip}>
              Skip for now
            </button>
            <button className="btn btn-secondary" onClick={handleBack}>
              ← Back
            </button>
          </div>
        </div>
      )}

      {step === 'complete' && (
        <div className="setup-screen">
          <div className="setup-content">
            <div className="setup-success">
              <h1 className="setup-title">🎉 You're all set!</h1>
              <p className="setup-subtitle">Your Malice is ready to go</p>

              <div className="setup-checklist">
                <div className="checklist-item">
                  <span className="checkmark">✓</span>
                  <div>
                    <div className="item-label">Color scheme</div>
                    <div className="item-value">
                      {colorScheme === 'default' && 'Malice Default'}
                      {colorScheme === 'custom' && `Custom Color (${customColor})`}
                      {colorScheme === 'coverArt' && 'Cover Art Inspired'}
                    </div>
                  </div>
                </div>

                <div className="checklist-item">
                  <span className="checkmark">✓</span>
                  <div>
                    <div className="item-label">YouTube Music account</div>
                    <div className="item-value">{signedIn ? 'Connected' : 'Skipped'}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="setup-buttons">
            <button className="btn btn-primary" onClick={handleStartExploring}>
              Start Exploring →
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
