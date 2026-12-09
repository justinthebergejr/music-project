import type { ReactNode } from 'react';

export type IconName =
  | 'home' | 'heart' | 'heart-filled' | 'library' | 'settings' | 'search' | 'chevron-left'
  | 'chevron-right' | 'chevron-down' | 'user' | 'minimize' | 'maximize' | 'close' | 'play'
  | 'pause' | 'previous' | 'next' | 'shuffle' | 'repeat' | 'volume-low' | 'volume-high'
  | 'sliders' | 'queue' | 'queue-next' | 'grid' | 'list' | 'more' | 'external' | 'link'
  | 'panel-collapse' | 'panel-expand' | 'folder' | 'checks' | 'artist' | 'album' | 'sign-out'
  | 'verified' | 'channel' | 'video' | 'music' | 'fullscreen' | 'fullscreen-exit' | 'theater' | 'check'
  | 'lyrics' | 'info' | 'plus' | 'edit' | 'trash' | 'playlist-add' | 'arrow-up' | 'arrow-down' | 'speed' | 'palette'
  | 'speaker' | 'plug' | 'sparkles' | 'waveform' | 'immersive' | 'typography';

const PATHS: Record<IconName, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  edit: <path d="M14.5 5.5 18.5 9.5M4.5 19.5l1-4.5L16 4.5a1.4 1.4 0 0 1 2 0l1.5 1.5a1.4 1.4 0 0 1 0 2L9 18.5z" />,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5" />,
  'playlist-add': <path d="M4 6.5h12M4 12h9M4 17.5h7M17.5 12.5v7M14 16h7" />,
  'arrow-up': <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />,
  'arrow-down': <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />,
  speed: <><path d="M4.5 17a8 8 0 1 1 15 0" /><path d="m12 13 4-4.5" /><circle cx="12" cy="13" r="1" /></>,
  speaker: <><rect x="6" y="3.5" width="12" height="17" rx="2.5" /><circle cx="12" cy="14" r="3" /><circle cx="12" cy="7.5" r="1" /></>,
  plug: <><path d="M9 3.5v4M15 3.5v4M7 7.5h10v3.5a5 5 0 0 1-10 0z" /><path d="M12 16v4.5" /></>,
  typography: <><path d="M4 7V5h10v2M9 5v14M7 19h4" /><path d="M14 12v-1h6v1M17 11v8M15.5 19h3" /></>,
  sparkles: <><path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6z" /><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" /></>,
  waveform: <path d="M3.5 12h2M7.5 8v8M11 5v14M14.5 9v6M18 7v10M20.5 12h0" />,
  immersive: <><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" /><path d="M9 15.5V9l6 3.2z" /></>,
  palette: <><path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7h2a4 4 0 0 0 4-4C20.6 7 16.8 3.5 12 3.5z" /><circle cx="7.8" cy="11" r="1" /><circle cx="10" cy="7.5" r="1" /><circle cx="14.2" cy="7.5" r="1" /></>,
  home: <path d="M4 10.5 12 4l8 6.5V20h-5.5v-6h-5v6H4z" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />,
  'heart-filled': <path fill="currentColor" d="M12 20s-7.5-4.6-7.5-10.1A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z" />,
  library: <path d="M5 4v16M10 4v16M14.5 4.5l5 15" />,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  'chevron-left': <path d="m14.5 6-6 6 6 6" />,
  'chevron-right': <path d="m9.5 6 6 6-6 6" />,
  'chevron-down': <path d="m6 9.5 6 6 6-6" />,
  user: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.8 20c.9-3.6 3.6-5.6 7.2-5.6s6.3 2 7.2 5.6" /></>,
  minimize: <path d="M6 12h12" />,
  maximize: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  play: <path fill="currentColor" d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2z" />,
  pause: <path fill="currentColor" stroke="none" d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z" />,
  previous: <><path d="M6 5v14" /><path fill="currentColor" d="M18 5.8v12.4a.6.6 0 0 1-.9.5L8.3 12.5a.6.6 0 0 1 0-1L17.1 5.3a.6.6 0 0 1 .9.5z" /></>,
  next: <><path d="M18 5v14" /><path fill="currentColor" d="M6 5.8v12.4a.6.6 0 0 0 .9.5l8.8-6.2a.6.6 0 0 0 0-1L6.9 5.3a.6.6 0 0 0-.9.5z" /></>,
  shuffle: <path d="M3.5 7h3c5 0 6 10 11 10h3M3.5 17h3c2 0 3.2-1.6 4.3-3.5M13.2 10.5C14.3 8.6 15.5 7 17.5 7h3M18 4.5 20.5 7 18 9.5M18 14.5l2.5 2.5-2.5 2.5" />,
  repeat: <path d="M4.5 11V9.5a3 3 0 0 1 3-3h12M16.5 3.5l3 3-3 3M19.5 13v1.5a3 3 0 0 1-3 3h-12M7.5 20.5l-3-3 3-3" />,
  'volume-low': <path d="M4 9.5h3l4.5-3.5v12L7 14.5H4zM15 9.5a3.5 3.5 0 0 1 0 5" />,
  'volume-high': <path d="M3.5 9.5h3L11 6v12l-4.5-3.5h-3zM14.5 9.5a3.5 3.5 0 0 1 0 5M17 7a7 7 0 0 1 0 10" />,
  sliders: <path d="M6 4v5M6 13v7M12 4v9M12 17v3M18 4v3M18 11v9M3.5 11h5M9.5 15h5M15.5 9h5" />,
  queue: <path d="M4 6.5h16M4 12h16M4 17.5h10" />,
  'queue-next': <path d="M4 6.5h12M4 12h8M4 17.5h8M15.5 13.5l4.5 3-4.5 3z" />,
  grid: <path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z" />,
  list: <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11M4.5 6.5h.5M4.5 12h.5M4.5 17.5h.5" />,
  more: <path strokeWidth="2.6" d="M5.5 12h.01M12 12h.01M18.5 12h.01" />,
  external: <path d="M13.5 4.5h6v6M19.5 4.5 11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10" />,
  link: <path d="M10.5 13.5a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M13.5 10.5a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" />,
  'panel-collapse': <path d="M9 5v14M14.5 9l3 3-3 3" />,
  'panel-expand': <path d="M15 5v14M9.5 9l-3 3 3 3" />,
  fullscreen: <path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" />,
  'fullscreen-exit': <path d="M9 4.5V9H4.5M15 4.5V9h4.5M19.5 15H15v4.5M4.5 15H9v4.5" />,
  theater: <><rect x="2.5" y="5" width="19" height="14" rx="2.2" /><path d="M7.5 9.5 5 12l2.5 2.5M16.5 9.5 19 12l-2.5 2.5" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  lyrics: <><path d="M4.5 5.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h-1a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z" /><path d="M8 9.5h8M8 12.5h5" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8v.2" /></>,
  folder: <path d="M3.5 7V5.5h6l2 2h9V19h-17z" />,
  checks: <path d="m4 7 2 2 4-4M13 7h7M4 15l2 2 4-4M13 15h7" />,
  artist: <><circle cx="12" cy="8.5" r="3.8" /><path d="M4.8 20c.9-3.6 3.6-5.6 7.2-5.6s6.3 2 7.2 5.6" /></>,
  album: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2" /></>,
  'sign-out': <path d="M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h10" />,
  video: <><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10.5 5-3v9l-5-3" /></>,
  music: <><path d="M9 18V5.5l11-2V16" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="17.5" cy="16" r="2.5" /></>,
  verified: <><path fill="currentColor" stroke="none" d="M12 2.5l2.4 1.7 2.9-.2 1 2.8 2.5 1.6-.8 2.8.8 2.8-2.5 1.6-1 2.8-2.9-.2L12 21.5l-2.4-1.7-2.9.2-1-2.8L3.2 15.6 4 12.8 3.2 10l2.5-1.6 1-2.8 2.9.2z" /><path stroke="var(--bg)" strokeWidth="2" d="m8.5 12 2.4 2.4 4.6-4.8" /></>,
  channel: <><rect fill="currentColor" stroke="none" x="2.5" y="5.5" width="19" height="13" rx="4" /><path fill="var(--bg)" stroke="none" d="M10 9.2v5.6l4.8-2.8z" /></>,
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>
  );
}

/** The lowercase "m" app mark (Space Grotesk Bold outline, SIL OFL). */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="70 0 718 504" aria-hidden="true">
      <g transform="matrix(1 0 0 -1 0 504)">
        <path fill="currentColor" d="M70 0V496H194V442H212Q225 467 255.0 485.5Q285 504 334 504Q387 504 419.0 483.5Q451 463 468 430H486Q503 462 534.0 483.0Q565 504 622 504Q668 504 705.5 484.5Q743 465 765.5 425.5Q788 386 788 326V0H662V317Q662 358 641.0 378.5Q620 399 582 399Q539 399 515.5 371.5Q492 344 492 293V0H366V317Q366 358 345.0 378.5Q324 399 286 399Q243 399 219.5 371.5Q196 344 196 293V0Z" />
      </g>
    </svg>
  );
}

/**
 * The "malice" wordmark (Space Grotesk Bold outlines, SIL OFL). Collapsed, the logo tile
 * shows only the "m"; expanded, it widens and the rest of the word slides into view.
 */
export function LogoWordmark() {
  return (
    <svg className="logo-wordmark" viewBox="70 0 3015 728" aria-hidden="true">
      <g transform="matrix(1 0 0 -1 0 714)" fill="currentColor">
        <path d="M70 0V496H194V442H212Q225 467 255 485.5Q285 504 334 504Q387 504 419 483.5Q451 463 468 430H486Q503 462 534 483Q565 504 622 504Q668 504 705.5 484.5Q743 465 765.5 425.5Q788 386 788 326V0H662V317Q662 358 641 378.5Q620 399 582 399Q539 399 515.5 371.5Q492 344 492 293V0H366V317Q366 358 345 378.5Q324 399 286 399Q243 399 219.5 371.5Q196 344 196 293V0Z" />
        <path className="logo-rest" d="M1078 -14Q1025 -14 983 4.5Q941 23 916.5 58.5Q892 94 892 145Q892 222 946 261Q1000 300 1084 300H1220V328Q1220 363 1198 385.5Q1176 408 1128 408Q1081 408 1058 386.5Q1035 365 1028 331L912 370Q924 408 950.5 439.5Q977 471 1021.5 490.5Q1066 510 1130 510Q1228 510 1285 461Q1342 412 1342 319V134Q1342 104 1370 104H1410V0H1326Q1289 0 1265 18Q1241 36 1241 66V67H1222Q1218 55 1204 35.5Q1190 16 1160 1Q1130 -14 1078 -14ZM1100 88Q1153 88 1186.5 117.5Q1220 147 1220 196V206H1093Q1058 206 1038 191Q1018 176 1018 149Q1018 122 1039 105Q1060 88 1100 88ZM1502 0V700H1628V0ZM1768 0V496H1894V0ZM1831 554Q1797 554 1773.5 576Q1750 598 1750 634Q1750 670 1773.5 692Q1797 714 1831 714Q1866 714 1889 692Q1912 670 1912 634Q1912 598 1889 576Q1866 554 1831 554ZM2267 -14Q2195 -14 2136.5 16Q2078 46 2044 103Q2010 160 2010 241V255Q2010 336 2044 393Q2078 450 2136.5 480Q2195 510 2267 510Q2338 510 2389 485Q2440 460 2471.5 416.5Q2503 373 2513 318L2391 292Q2385 337 2356 367.5Q2327 398 2270 398Q2213 398 2174.5 361Q2136 324 2136 253V243Q2136 173 2174.5 135.5Q2213 98 2270 98Q2327 98 2356.5 127.5Q2386 157 2394 205L2516 176Q2503 123 2471.5 79.5Q2440 36 2389 11Q2338 -14 2267 -14ZM2846 -14Q2772 -14 2715.5 17.5Q2659 49 2627.5 106.5Q2596 164 2596 242V254Q2596 332 2627 389.5Q2658 447 2714 478.5Q2770 510 2844 510Q2917 510 2971 477.5Q3025 445 3055 387.5Q3085 330 3085 254V211H2724Q2726 160 2762 128Q2798 96 2850 96Q2903 96 2928 119Q2953 142 2966 170L3069 116Q3055 90 3028.5 59.5Q3002 29 2958 7.5Q2914 -14 2846 -14ZM2725 305H2957Q2953 348 2922.5 374Q2892 400 2843 400Q2792 400 2762 374Q2732 348 2725 305Z" />
      </g>
    </svg>
  );
}

/** Animated bars marking the row that is playing. Static when paused or reduced motion. */
export function PlayingBars({ active }: { active: boolean }) {
  return <span className="playing-bars" data-active={active || undefined} aria-hidden="true"><i /><i /><i /></span>;
}
