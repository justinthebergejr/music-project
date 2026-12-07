import React, { useState } from 'react';
import '../styles/setup.css';
import type { AccountPhase, AccountProfile } from '../core/platform/account';

export interface SetupState {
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
 * Per design system guidelines, the app uses shared coral/warm-gray tokens.
 * No color customization: artwork does not replace the app's accent colors.
 * Setup focuses on YouTube Music sign-in only.
 */
export const Setup: React.FC<SetupProps> = ({ onComplete, account, onConnect }) => {
  const [step, setStep] = useState<'welcome' | 'signin' | 'complete'>('welcome');
  const signedIn = account?.phase === 'connected';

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
      signedIn,
      completed: true,
    };
    
    // Store setup completion in localStorage
    localStorage.setItem('malice:setup-complete', 'true');
    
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
              <h2 className="setup-heading">What you can do</h2>
              <ul className="setup-features">
                <li>Stream from your YouTube Music library</li>
                <li>Control playback speed (0.75x–2.0x)</li>
                <li>Fine-tune with a 10-band equalizer</li>
                <li>Manage lyrics, offline files, and cache</li>
                <li>Beautiful dark interface on Windows & macOS</li>
              </ul>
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
                    <div className="item-label">YouTube Music account</div>
                    <div className="item-value">{signedIn ? 'Connected' : 'Skipped'}</div>
                  </div>
                </div>

                <div className="checklist-item">
                  <span className="checkmark">✓</span>
                  <div>
                    <div className="item-label">Ready to explore</div>
                    <div className="item-value">Start listening now</div>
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
