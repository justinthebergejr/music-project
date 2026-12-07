# Phase 4 Implementation Guide

**Branch:** `phase/4-setup-settings`  
**Start Date:** Dec 6, 2026  
**Target Completion:** Dec 20, 2026

---

## ✅ Files Created This Session

### Core Components
- ✅ `src/views/Setup.tsx` - First-run setup wizard (3-step)
- ✅ `src/views/Settings.tsx` - Full settings page (5 sections)
- ✅ `src/features/playbackSpeed/SpeedControl.tsx` - Speed control button + menu
- ✅ `src/hooks/useIsMobile.ts` - Mobile detection hooks

### Styling
- ✅ `src/styles/setup.css` - Setup wizard styles
- ✅ `src/styles/settings.css` - Settings page styles
- ✅ `src/styles/speed-control.css` - Speed control styles

### Utilities
- ✅ `src/features/playbackSpeed/usePlaybackSpeed.ts` - Playback speed management
- ✅ `docs/phase-4-plan.md` - Detailed Phase 4 plan

### Documentation
- ✅ `docs/phase-4-implementation.md` - This file

---

## 🚀 Integration Steps

### Step 1: Connect Setup Wizard to App

**In `src/App.tsx`:**

```typescript
import { Setup, type SetupState } from './views/Setup';
import { useEffect, useState } from 'react';

export function App() {
  const [setupComplete, setSetupComplete] = useState(() => {
    return localStorage.getItem('malice:setup-complete') === 'true';
  });

  const handleSetupComplete = (state: SetupState) => {
    // Apply color scheme
    applyColorScheme(state.colorScheme, state.customColor);
    
    // Store state
    localStorage.setItem('malice:setup-complete', 'true');
    localStorage.setItem('malice:color-scheme', state.colorScheme);
    if (state.customColor) {
      localStorage.setItem('malice:custom-color', state.customColor);
    }
    
    setSetupComplete(true);
  };

  if (!setupComplete) {
    return <Setup onComplete={handleSetupComplete} />;
  }

  return (
    // ... existing app layout
  );
}
```

### Step 2: Add Settings Page Route

**In navigation/routing:**

```typescript
import { Settings } from './views/Settings';

// Add to route handlers:
case 'settings':
  return <Settings 
    initialState={loadSettingsFromStorage()} 
    onSave={handleSettingsSave} 
  />;
```

### Step 3: Integrate Playback Speed Control

**In player controls:**

```typescript
import { SpeedControl } from './features/playbackSpeed/SpeedControl';
import { usePlaybackSpeed } from './features/playbackSpeed/usePlaybackSpeed';

export function PlayerControls({ audioElement }) {
  const { speed, changeSpeed } = usePlaybackSpeed(audioElement);

  return (
    <div className="player-controls">
      {/* ... other controls ... */}
      <SpeedControl 
        currentSpeed={speed} 
        onSpeedChange={changeSpeed} 
      />
      {/* ... volume, etc ... */}
    </div>
  );
}
```

### Step 4: Apply Mobile Responsive Layout

**In `src/App.tsx` or relevant layout component:**

```typescript
import { useIsMobile } from './hooks/useIsMobile';

export function AppLayout() {
  const isMobile = useIsMobile();

  return (
    <div className={`app-layout ${isMobile ? 'mobile' : 'desktop'}`}>
      {isMobile ? (
        // Mobile layout: hamburger menu, full-width content
        <>
          <MobileHeader />
          <MobileContent />
          <MobilePlayer />
        </>
      ) : (
        // Desktop layout: sidebar, content, panel
        <>
          <Sidebar />
          <MainContent />
          <PlayerPanel />
        </>
      )}
    </div>
  );
}
```

**Add mobile CSS to `src/App.css`:**

```css
@media (orientation: portrait), (max-width: 800px) {
  .sidebar {
    display: none; /* Hide sidebar */
  }

  .hamburger-menu {
    display: block; /* Show hamburger */
  }

  .main-content {
    width: 100%;
  }

  .player-panel {
    position: static;
    width: 100%;
    margin-top: 20px;
  }

  .artwork {
    width: 100%;
    aspect-ratio: 1 / 1;
  }

  .controls {
    justify-content: center;
  }
}
```

---

## 📋 Implementation Checklist

### Setup Wizard (Complete ✅)
- [x] Welcome screen with color scheme selection
- [x] 3 color options (Default, Custom, Cover Art)
- [x] Color preview tiles
- [x] Sign-in screen with benefits list
- [x] Completion screen with checklist
- [ ] Connect to App.tsx (wire up)
- [ ] Store setup state persistently
- [ ] Add first-run detection logic

### Settings Page (Complete ✅)
- [x] 5 main sections (Lyrics, Playback, Cache, Appearance, Advanced)
- [x] Collapsible section headers
- [x] Lyrics provider drag-to-reorder UI
- [x] Musixmatch token management
- [x] Spotify connection toggle
- [x] Lyrics offset slider
- [x] Playback speed buttons (0.75x - 2.0x)
- [x] Autoplay and shuffle toggles
- [x] Repeat mode selector
- [x] Cache size display and management
- [x] Color scheme selector
- [x] Theme selector (Dark/Light/System)
- [x] Font size selector
- [x] Accessibility toggles
- [x] Account management
- [x] Danger zone (reset settings)
- [ ] Connect to App.tsx (wire up)
- [ ] Implement actual settings storage
- [ ] Add drag-to-reorder functionality
- [ ] Hook up real API calls for providers
- [ ] Implement cache clearing

### Playback Speed Control (Complete ✅)
- [x] Speed button in player
- [x] Dropdown menu with 5 speed options
- [x] Visual indicator for current speed
- [x] HTML5 playbackRate integration
- [x] Speed persistence in localStorage
- [x] Hook for audio element integration
- [ ] Connect to player controls in App
- [ ] Test with actual audio playback
- [ ] Verify lyrics stay mostly in sync at speed

### Mobile Layout (Partial ✅)
- [x] useIsMobile hook for detection
- [x] useWindowSize hook for dimensions
- [ ] Add mobile CSS breakpoints to App.css
- [ ] Hamburger menu component
- [ ] Mobile header component
- [ ] Mobile player stack layout
- [ ] Test on various screen sizes
- [ ] Touch-friendly button sizes

### Artist Logos (Optional)
- [ ] useArtistLogo hook for Refractify API
- [ ] ArtistLogo component
- [ ] Integration with About This Song
- [ ] Fallback to YouTube avatar
- [ ] Local caching

### Spotify Canvas (Optional)
- [ ] useSpotifyCanvas hook for Canvas API
- [ ] SpotifyCanvas component
- [ ] Video looping with muted audio
- [ ] Error handling and fallback
- [ ] Toggle between video/canvas modes

---

## 🔧 Configuration & Storage

### LocalStorage Keys

```typescript
// Setup
localStorage.setItem('malice:setup-complete', 'true' | 'false');
localStorage.setItem('malice:color-scheme', 'default' | 'custom' | 'coverArt');
localStorage.setItem('malice:custom-color', '#RRGGBB');

// Playback
localStorage.setItem('malice:playback-speed', '0.75' | '1.0' | '1.25' | '1.5' | '2.0');
localStorage.setItem('malice:autoplay', 'true' | 'false');
localStorage.setItem('malice:shuffle-default', 'true' | 'false');
localStorage.setItem('malice:repeat-mode', 'off' | 'playlist' | 'one');

// Lyrics
localStorage.setItem('malice:lyrics-providers', JSON.stringify([...providers]));
localStorage.setItem('malice:lyrics-offset', '0.5' | '-2.5' | etc);

// Appearance
localStorage.setItem('malice:theme', 'dark' | 'light' | 'system');
localStorage.setItem('malice:font-size', 'small' | 'normal' | 'large');
localStorage.setItem('malice:reduce-motion', 'true' | 'false');
```

---

## 🎨 Color Scheme Implementation

### Default Colors (Malice Default)
```css
--primary-bg: #0f0f12;
--secondary-bg: #1a1a1f;
--tertiary-bg: #242429;
--accent: #FF664D; /* Coral red */
--text-primary: #ffffff;
--text-secondary: #9d9d9d;
--border: #2a2a2f;
```

### Custom Color
- Let user pick any hex color
- Apply to accent elements:
  - Buttons (.btn-primary)
  - Sliders (--accent)
  - Now Playing panel accent
  - Highlights in settings

### Cover Art Inspired
- Extract dominant color from album artwork (already in `core/theme/palette.ts`)
- Apply to now playing panel background
- Apply to accent elements
- Fallback to coral when no song playing

### Implementation
```typescript
function applyColorScheme(scheme: string, customColor?: string) {
  const root = document.documentElement;
  
  if (scheme === 'default') {
    root.style.setProperty('--accent', '#FF664D');
  } else if (scheme === 'custom' && customColor) {
    root.style.setProperty('--accent', customColor);
  } else if (scheme === 'coverArt') {
    // Will be set dynamically when song loads
    // See features/theme/useArtworkGradient.ts
  }
}
```

---

## 📊 Testing Strategy

### Unit Tests to Add

**Setup.tsx**
```typescript
describe('Setup Wizard', () => {
  it('should render welcome screen on first step');
  it('should allow color scheme selection');
  it('should proceed to signin screen');
  it('should mark setup complete when finished');
  it('should persist setup state to localStorage');
});
```

**Settings.tsx**
```typescript
describe('Settings Page', () => {
  it('should render all 5 sections');
  it('should toggle sections when clicked');
  it('should update playback speed');
  it('should handle token input');
  it('should save settings');
});
```

**usePlaybackSpeed.ts**
```typescript
describe('usePlaybackSpeed', () => {
  it('should initialize from localStorage');
  it('should update audio element playbackRate');
  it('should validate speed values');
  it('should persist speed to localStorage');
  it('should format speed correctly');
});
```

**useIsMobile.ts**
```typescript
describe('useIsMobile', () => {
  it('should detect portrait orientation');
  it('should update on window resize');
  it('should handle landscape -> portrait transition');
});
```

### Integration Tests
```typescript
describe('Phase 4 Integration', () => {
  it('should show setup on first launch');
  it('should not show setup after completion');
  it('should apply color scheme from setup');
  it('should load settings page from menu');
  it('should persist all settings across app reload');
  it('should apply mobile layout on resize');
  it('should switch playback speed in player');
});
```

---

## 🐛 Known Issues & TODOs

### Critical
- [ ] Wire Setup component to App.tsx
- [ ] Wire Settings component to App.tsx
- [ ] Implement actual settings storage system
- [ ] Hook playback speed to HTML5 audio element
- [ ] Add mobile CSS breakpoints

### High Priority
- [ ] Drag-to-reorder for lyrics providers
- [ ] Real Musixmatch token validation
- [ ] Real Spotify OAuth flow
- [ ] Cache clearing functionality
- [ ] Token clear functionality

### Medium Priority
- [ ] Artist logo integration (Refractify)
- [ ] Spotify Canvas integration
- [ ] Volume bar in lyrics mode
- [ ] Follow button on artist card

### Nice to Have
- [ ] Settings search/filter
- [ ] Settings keyboard navigation
- [ ] Animated transitions between setup steps
- [ ] Settings import/export
- [ ] Settings profile system

---

## 📝 Commit Messages

Recommended commits for Phase 4:

```bash
# Setup
git commit -m "feat: add first-run setup wizard (color scheme, sign-in)"

# Settings
git commit -m "feat: add comprehensive settings page with 5 sections"

# Speed Control
git commit -m "feat: add playback speed control (0.75x-2.0x)"

# Mobile
git commit -m "feat: add responsive mobile layout for portrait windows"

# Integration
git commit -m "feat: integrate all Phase 4 components into App"

# Tests
git commit -m "test: add comprehensive tests for Phase 4 features"

# Polish
git commit -m "fix: improve UX and polish Phase 4 details"
```

---

## 🎯 Success Criteria

✅ Users see setup wizard on first launch  
✅ Setup allows color scheme selection  
✅ Setup stores preferences persistently  
✅ Settings page has all 5 sections working  
✅ Lyrics provider order is drag-reorderable  
✅ Playback speed changes audio rate (0.75x-2.0x)  
✅ Playback speed persists across app reload  
✅ Mobile layout works on portrait windows  
✅ All changes persist across app reload  
✅ 112+ tests passing (at least)  
✅ Zero TypeScript errors  
✅ Zero ESLint warnings  
✅ Code follows existing patterns  

---

## 📚 Reference Files

- `docs/phase-4-plan.md` - Detailed feature requirements
- `src/views/Setup.tsx` - Setup component (ready to wire)
- `src/views/Settings.tsx` - Settings component (ready to wire)
- `src/features/playbackSpeed/SpeedControl.tsx` - Speed control UI
- `src/features/playbackSpeed/usePlaybackSpeed.ts` - Speed logic
- `src/hooks/useIsMobile.ts` - Mobile detection
- `src/styles/setup.css` - Setup styling
- `src/styles/settings.css` - Settings styling
- `src/styles/speed-control.css` - Speed control styling

---

## 🚀 Next Steps

1. **Wire Setup to App.tsx** - Detect first run, show wizard, store preferences
2. **Wire Settings to App.tsx** - Add navigation link, load/save settings
3. **Integrate Playback Speed** - Add to player controls, test with audio
4. **Apply Mobile Layout** - Add CSS breakpoints, test responsiveness
5. **Add Drag-to-Reorder** - Install dnd-kit or react-dnd, implement provider reordering
6. **Implement Real APIs** - Connect to actual providers, tokens, Spotify OAuth
7. **Add Tests** - Write unit and integration tests for all features
8. **Polish & Optimize** - Performance, UX improvements, edge case handling
9. **Submit PR** - Review, iterate, merge to main

---

**Status:** Components complete, awaiting integration into App.tsx  
**Last Updated:** Dec 6, 2026
