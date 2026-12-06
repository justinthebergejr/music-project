import { Icon } from '../Icon';
import type { SignInPromptProps } from './LibraryPage';

/** Signed-out library state. The title bar profile button offers the same action. */
export function SignInPrompt({ nativeAvailable, busy, phase, error, onConnect }: SignInPromptProps) {
  return (
    <section className="sign-in-prompt" aria-labelledby="sign-in-title">
      <span className="sign-in-icon" aria-hidden="true"><Icon name="user" /></span>
      <h2 id="sign-in-title">YouTube Music</h2>
      {error && <p className="account-error" role="status">{error}</p>}
      {!nativeAvailable ? <p className="view-status">Desktop app required</p> : (
        <button type="button" className="button-accent" onClick={onConnect} disabled={busy || phase !== 'disconnected'}>
          {phase === 'connecting' ? 'Signing in…' : 'Sign in'}
        </button>
      )}
    </section>
  );
}
