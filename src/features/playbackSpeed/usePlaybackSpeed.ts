import { useState, useEffect, useCallback } from 'react';
import type { PlayerController } from '../../core/player/PlayerController';

/**
 * Hook for managing audio playback speed
 * Uses native HTML5 audio.playbackRate API via PlayerController
 */
export function usePlaybackSpeed(player: PlayerController | null) {
  const [speed, setSpeed] = useState<number>(1.0);

  // Load saved speed from localStorage on mount
  useEffect(() => {
    const savedSpeed = localStorage.getItem('malice:playback-speed');
    if (savedSpeed) {
      const parsedSpeed = parseFloat(savedSpeed);
      if (![0.75, 1.0, 1.25, 1.5, 2.0].includes(parsedSpeed)) {
        setSpeed(1.0);
      } else {
        setSpeed(parsedSpeed);
        if (player) {
          player.setPlaybackRate(parsedSpeed);
        }
      }
    }
  }, [player]);

  // Update player when speed changes
  useEffect(() => {
    if (player) {
      player.setPlaybackRate(speed);
    }
  }, [speed, player]);

  const changeSpeed = useCallback((newSpeed: number) => {
    // Validate speed is in allowed range
    if (![0.75, 1.0, 1.25, 1.5, 2.0].includes(newSpeed)) {
      console.warn(`Invalid playback speed: ${newSpeed}. Using 1.0x`);
      newSpeed = 1.0;
    }

    setSpeed(newSpeed);

    // Persist to localStorage
    localStorage.setItem('malice:playback-speed', newSpeed.toString());

    // Apply to player
    if (player) {
      player.setPlaybackRate(newSpeed);
    }
  }, [player]);

  return {
    speed,
    changeSpeed,
    isNormalSpeed: speed === 1.0,
  };
}

/**
 * Calculate effective duration based on playback speed
 * @example
 * // At 1.5x speed, 3:00 song plays in 2:00
 * getEffectiveDuration(180, 1.5) // 120 seconds
 */
export function getEffectiveDuration(normalDuration: number, speed: number): number {
  return normalDuration / speed;
}

/**
 * Calculate how much real time has elapsed based on audio currentTime and speed
 * @example
 * // Audio at 1:00 with 1.5x speed = 1:30 of real time passed
 * getRealTimeElapsed(60, 1.5) // 90 seconds
 */
export function getRealTimeElapsed(audioCurrentTime: number, speed: number): number {
  return audioCurrentTime * speed;
}

/**
 * Format speed as displayable string
 * @example
 * formatSpeed(1.5) // "1.5x"
 * formatSpeed(2.0) // "2.0x" or "2x"
 */
export function formatSpeed(speed: number): string {
  if (speed === 1.0) return '1x';
  return speed.toFixed(2).replace(/\.?0+$/, '') + 'x';
}
