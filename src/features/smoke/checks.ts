export type CheckState = 'todo' | 'pass' | 'fail';

export interface Check {
  id: string;
  label: string;
  state: CheckState;
  detail?: string;
}

export const INITIAL_CHECKS: Check[] = [
  { id: 'graph', label: 'Audio graph', state: 'todo' },
  { id: 'toolchain', label: 'yt-dlp verification', state: 'todo' },
  { id: 'analyser', label: 'Analyser signal', state: 'todo' },
  { id: 'local', label: 'Local playback', state: 'todo' },
  { id: 'resolve', label: 'YouTube resolution', state: 'todo' },
  { id: 'yt', label: 'YouTube playback', state: 'todo' },
  { id: 'seek', label: 'Seek latency < 500 ms', state: 'todo' },
];
