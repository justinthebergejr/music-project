import { useState } from 'react';
import type { DeviceCode } from '../core/platform/account';
import { Dialog } from './Dialog';

/** Web sign-in: the code to type at google.com/device. Closes itself once Google says yes. */
export function DeviceSignIn({ device, onCancel }: { device: DeviceCode; onCancel: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(device.code).then(() => setCopied(true), () => undefined);
  };
  const url = /^https:\/\/([\w-]+\.)*google\.com\//u.test(device.url) ? device.url : 'https://www.google.com/device';
  return (
    <Dialog title="Sign in with Google" onClose={onCancel}
      actions={<>
        <button type="button" className="button-tonal" onClick={onCancel}>Cancel</button>
        <a className="button-accent device-open" href={url} target="_blank" rel="noreferrer noopener" data-autofocus>
          Open {url.replace(/^https:\/\/(www\.)?/u, '').replace(/\/$/u, '')}
        </a>
      </>}>
      <p className="device-lead">Go to google.com/device on any phone or computer and enter this code.</p>
      <button type="button" className="device-code" onClick={copy} title="Copy code">
        {device.code}
      </button>
      <p className="device-hint" aria-live="polite">
        <span className="inline-spinner" aria-hidden="true" />
        {copied ? 'Copied. Waiting for Google…' : 'Waiting for Google…'}
      </p>
    </Dialog>
  );
}
