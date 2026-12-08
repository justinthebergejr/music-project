import { readArtwork } from '../platform/artwork';
import { gradientFromPixels, paletteFromPixels, vividPaletteFromPixels, type ArtworkPalette } from './palette';

/** One small sample per artwork, independent of the audio animation loop. */
export async function extractArtworkPalette(url: string, signal: AbortSignal): Promise<ArtworkPalette> {
  return paletteFromPixels((await samplePixels(url, signal)).pixels);
}

/** Accent and ambient colors from one sample, outside the audio animation loop. */
export async function extractVividPalette(url: string, signal: AbortSignal): Promise<ArtworkPalette> {
  const { pixels, canvas } = await samplePixels(url, signal);
  const palette = vividPaletteFromPixels(pixels);
  // Reuse the decoded thumbnail. The glow follows the same request and lifetime as the colors.
  return palette.gradient ? { ...palette, glow: canvas.toDataURL() } : palette;
}

/** Colors for the lyrics background, from the same small sample. */
export async function extractArtworkGradient(url: string, signal: AbortSignal): Promise<string[]> {
  return gradientFromPixels((await samplePixels(url, signal)).pixels);
}

async function samplePixels(url: string, signal: AbortSignal) {
  const bytes = await readArtwork(url, signal);
  const blob = new Blob([bytes]);
  let image: ImageBitmap | HTMLImageElement;
  let objectUrl: string | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      image = await createImageBitmap(blob);
    } else {
      objectUrl = URL.createObjectURL(blob);
      const element = new Image();
      await new Promise<void>((resolve, reject) => {
        element.onload = () => resolve();
        element.onerror = () => reject(new Error('Artwork decode failed'));
        element.src = objectUrl!;
      });
      image = element;
    }
    try {
      if (signal.aborted) throw new Error('Artwork cancelled');
      const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
      const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
      if (!width || !height || width > 4096 || height > 4096) throw new Error('Artwork dimensions');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Artwork canvas unavailable');
      context.drawImage(image, 0, 0, 64, 64);
      return { pixels: context.getImageData(0, 0, 64, 64).data, canvas };
    } finally {
      if ('close' in image) image.close();
    }
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
