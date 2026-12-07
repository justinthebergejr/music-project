import React, { useState, useRef, useEffect } from 'react';
import '../../styles/speed-control.css';

export interface SpeedControlProps {
  currentSpeed: number;
  onSpeedChange: (speed: number) => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const SpeedControl: React.FC<SpeedControlProps> = ({ currentSpeed, onSpeedChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSpeedSelect = (speed: number) => {
    onSpeedChange(speed);
    setIsOpen(false);
  };

  const formatSpeed = (speed: number) => {
    // Format as "1.0x", "1.5x", etc.
    return speed.toFixed(2).replace(/\.?0+$/, '') + 'x';
  };

  return (
    <div className="speed-control" ref={containerRef}>
      <button
        className="speed-button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Playback speed"
        title={`Playback speed: ${formatSpeed(currentSpeed)}`}
      >
        <span className="speed-icon">🎚️</span>
        <span className="speed-label">{formatSpeed(currentSpeed)}</span>
      </button>

      {isOpen && (
        <div className="speed-menu">
          <div className="speed-menu-header">Playback Speed</div>
          <div className="speed-menu-items">
            {SPEED_OPTIONS.map((speed) => (
              <button
                key={speed}
                className={`speed-menu-item ${currentSpeed === speed ? 'active' : ''}`}
                onClick={() => handleSpeedSelect(speed)}
              >
                <span className="speed-value">{formatSpeed(speed)}</span>
                {currentSpeed === speed && <span className="speed-check">✓</span>}
              </button>
            ))}
          </div>
          <div className="speed-menu-footer">
            <small>Change how fast audio plays</small>
          </div>
        </div>
      )}
    </div>
  );
};
