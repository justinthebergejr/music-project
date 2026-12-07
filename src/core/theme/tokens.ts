export interface ArtworkPalette {
  accent: string;
  onAccent: string;
  accentSoft: string;
  accentDark?: string;
  accentLight?: string;
}

/** Default app identity, independent of the current album cover. */
export const CORAL_PALETTE: ArtworkPalette = {
  accent: '#ff664d',
  onAccent: '#20120e',
  accentSoft: '#49302f',
};

export const SILVER_PALETTE: ArtworkPalette = {
  accent: '#bdc7d3',
  onAccent: '#18212a',
  accentSoft: '#2a323c',
};
