# Phase 4: Setup, Settings, Mobile Layout

**Start Date:** Dec 6, 2026  
**Target:** Dec 20, 2026 (2 weeks)  
**Status:** Planning

## Overview

Phase 4 completes onboarding and configuration for Malice. Users will set up color preferences on first launch, sign in to YouTube Music, and access comprehensive settings for lyrics, playback, cache, and appearance. Mobile layout support allows the app to work on vertical windows.

---

## 1. First-Run Setup Screens

### 1.1 Setup Flow (3 Steps)

**Step 1: Welcome & Color Scheme Selection**
- Display: "Welcome to Malice"
- Subtitle: "A beautiful YouTube Music client"
- Three options (radio buttons):
  1. **Malice Default** (selected by default)
     - Warm grays with coral/red accents
     - Current design system
     - Preview: Small tile showing current color palette
  2. **Custom Color**
     - Color picker (Material 3 color picker or native HTML5)
     - Preview of selected color applied to UI elements
     - Shows accent color in buttons, now playing panel, sliders
  3. **Cover Art Inspired**
     - Explanation: "App colors change with every song"
     - Preview: Shows gradient from album artwork
     - Note: "Displays white when no song is playing"
     - Fallback color info
- Buttons: `[Next]` `[Skip for now]`

**Step 2: YouTube Music Sign-In**
- Display: "Sign in to YouTube Music"
- Explanation: "Access your library, playlists, liked songs, and more"
- Benefits list:
  - View your YouTube Music library
  - Access your playlists
  - Save liked songs
  - Create new playlists
  - Follow artists
  - Synced with YouTube Music on mobile
- Security note: "Your data is stored securely in OS Keychain"
- Buttons: `[Sign In with Google]` `[Skip for now]` `[← Back]`
- After sign-in: Display "Signed in as: [User Name]"

**Step 3: Completion**
- Display: "You're all set!"
- Checklist of what's ready:
  - ✓ Color scheme: [Selected scheme]
  - ✓ YouTube Music account: [Connected/Skipped]
- Button: `[Start Exploring]`

### 1.2 Technical Implementation

**Component:** `src/views/Setup.tsx`

```typescript
interface SetupStep {
  id: 'welcome' | 'signin' | 'complete';
  title: string;
  content: ReactNode;
}

interface SetupState {
  currentStep: number;
  colorScheme: 'default' | 'custom' | 'coverArt';
  customColor?: string;
  signedIn: boolean;
  completed: boolean;
}
```

**Storage:**
- LocalStorage key: `malice:setup-complete` (boolean)
- Settings storage: Use existing settings/config system
- Read from: `localStorage.getItem('malice:setup-complete')`
- After setup: Set all values in app state + localStorage

**Flow Control:**
- Check `malice:setup-complete` on app launch
- If false: Show setup screens
- If true: Show normal library/home page
- User can re-run setup from Settings → "Run Setup Again"

---

## 2. Full Settings Page

### 2.1 Layout

**Left sidebar** (160px):
- Settings icon (highlighted)
- Back button to library
- Mobile: Hamburger menu

**Main content area:**
- Title: "Settings"
- Grouped sections with collapsible cards
- Right-align settings (toggles, dropdowns, buttons)

### 2.2 Sections

#### **📺 Lyrics & Providers** (Expandable)

**Provider Order (Drag-to-Reorder)**
```
1. ⋮⋮ Spicy Lyrics      [Toggle: Off] [Needs Spotify]
2. ⋮⋮ BiniLyrics        [Toggle: On]
3. ⋮⋮ Musixmatch        [Toggle: On]  [Token: ••••••••]
4. ⋮⋮ Unison            [Toggle: On]
5. ⋮⋮ LRCLIB            [Toggle: On]
6. ⋮⋮ BetterLyrics      [Toggle: On]
7. ⋮⋮ SimpMusic         [Toggle: On]
```

**Drag-to-reorder** using `react-dnd` or `dnd-kit`
- Hover: Show grab cursor
- Drag: Provider moves in list
- Save: Call backend to persist order

**Musixmatch Token Management**
- Input field: "Musixmatch Desktop Token"
- Helper text: "Get from Musixmatch desktop app settings"
- Buttons: `[Paste Token]` `[Clear Token]` `[Test]`
- Status: Shows ✓ if valid, ✗ if invalid/missing

**Spotify Sign-In** (Optional)
- Status: "Not connected" or "Connected as [User]"
- Button: `[Connect Spotify]` or `[Disconnect]`
- Unlocks: Spicy Lyrics + Spotify Canvas
- Scope: Requires minimal permissions

**Lyrics Timing Offset**
- Slider: `-2.5s to +5.0s` (or `-5s to +10s`)
- Current value display: "Current: 0.0s"
- Description: "Adjust for music videos with long intros"
- Preview: "Example: If intro is 2.5s, set to +2.5s"

#### **🎵 Playback**

**Playback Speed** (New in Phase 4)
- Buttons/dropdown: `0.75x | 1.0x | 1.25x | 1.5x | 2.0x`
- Description: "Change playback speed without changing pitch"
- Persistent: Remember last selected speed per user

**Autoplay**
- Toggle: "Play next song when queue ends"
- Toggle: "Start with shuffle by default"

**Repeat Mode**
- Dropdown: `Off | Playlist | One Song`
- Description: "What to do at end of playlist"

#### **💾 Cache & Storage**

**Cache Size Management**
- Display: "Current: 450 MB / 500 MB" with progress bar
- Percentage: "90%"
- Buttons: `[Clear Cache]` `[Configure...]`
- Warning: "Clearing cache requires re-downloading songs"

**Cache Behavior**
- Toggle: "Remove oldest when cache is full"
- Toggle: "Keep currently playing song"
- Toggle: "Prioritize recently played"

**Cache Location**
- Text: "~/.malice/cache"
- Button: `[Open in Finder/Explorer]`

#### **🎨 Appearance**

**Color Scheme**
- Dropdown/Radio: `Malice Default | Custom Color | Cover Art Inspired`
- Shows current selection
- Color picker if Custom selected

**Theme**
- Radio: `Dark | Light | System (follow OS)`
- Description: "Light theme optimized for daytime use"

**Font Size**
- Radio: `Small | Normal | Large`
- Preview: Shows sample text in each size

**Accessibility**
- Toggle: "Reduce motion (disable animations)"
- Toggle: "High contrast mode"
- Toggle: "Increase UI padding"

#### **🔧 Advanced**

**Account**
- Display: "Logged in as: [User Name]"
- Button: `[Sign Out of YouTube Music]`
- Note: "Removes token, keeps cached songs"

**Session Location**
- Path: "/Users/username/.malice/session.bin"
- Button: `[Show in Finder]`

**Diagnostics**
- Button: `[View Logs]`
- Button: `[Check for Updates]`
- Button: `[About Malice]`

**Danger Zone**
- Button: `[Reset All Settings to Defaults]`
- Warning: "This cannot be undone"
- Requires confirmation dialog

---

## 3. Mobile Layout

### 3.1 Responsive Breakpoint

**Trigger:** Window height > Window width

```typescript
useMediaQuery('(orientation: portrait)') // OR
window.innerHeight > window.innerWidth
```

### 3.2 Layout Changes

**Sidebar → Hamburger**
- Hide left sidebar (160px)
- Add hamburger menu (☰) in top-left
- Menu overlay when opened

**Main Content → Full Width**
- Expand to fill width
- Proper padding for small screens

**Player Panel**
- Stack below content (not on right side)
- Full width
- Scrollable content above
- Controls sticky at bottom

**Tab Navigation**
- Tabs horizontal (Playlists | Songs | Artists | Albums)
- Scroll horizontally if needed

**Artwork**
- Full width in player
- Proper square aspect ratio
- Centered below title

**Controls**
- Centered vertically
- Touch-friendly sizes (44px minimum)
- Proper spacing between buttons

### 3.3 CSS Implementation

```typescript
// In App.css or new responsive breakpoint

@media (orientation: portrait) or max-width <= 800px {
  .sidebar {
    display: none;
  }
  
  .hamburger-menu {
    display: block;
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
  
  .now-playing {
    flex-direction: column;
  }
}
```

---

## 4. Artist Logos (Optional - Nice to Have)

### 4.1 Integration with Refractify

**Method:** Use Refractify API (Justin's project)
- Endpoint: `https://api.refractify.dev/artist/[artist-id]`
- Returns: High-res artist logo/avatar
- Fallback: Use existing artist avatar
- Caching: Store locally to avoid repeated API calls

**UI Changes:**
- About This Song → Show artist logo instead of avatar
- Artist Card → Logo at top
- Now Playing → Small logo next to artist name (optional)

**Implementation:**
- New hook: `useArtistLogo(artistId)`
- Fetch from Refractify API
- Cache in localStorage/state
- Fallback to YouTube Music avatar

---

## 5. Spotify Canvas (Optional - Nice to Have)

### 5.1 Integration

**Requirements:**
- Spotify sign-in (Phase 4 setting)
- Spotify API access token
- Track lookup by ISRC or Spotify ID

**Data Source:**
- Reference: https://github.com/qbnu/yt-dlp-SpotifyCanvas
- Endpoint: Spotify API → Canvas URL for track
- Returns: 3-8 second looping video URL

**UI Placement:**
1. **Now Playing Panel**
   - Replace static album art with video
   - Loop continuously
   - Muted (audio from YouTube Music)
   
2. **Theater Mode**
   - Alternative to music video
   - Full-screen looping video
   - User can toggle: Music Video ↔ Canvas

**Implementation:**
- New component: `<SpotifyCanvas />`
- Video loop: `<video autoPlay loop muted src={canvasUrl} />`
- Error handling: Fallback to cover art if Canvas unavailable
- Cache: Store Canvas URLs to avoid repeated lookups

---

## 6. Smaller Items (Phase 4+)

These are listed as open items but can be deferred:

### 6.1 Follow Button on Artist Card
- **Requires:** YouTube InnerTube API `subscription/subscribe` and `unsubscribe` commands
- **Data:** `channelIds` from artist header
- **UI:** Replace "View" button with toggle "Follow" / "Following"
- **State:** Read from artist header's subscribe button on page load
- **Deferral:** Can move to Phase 5 if time-constrained

### 6.2 Like Songs
- **UI:** ❤️ button on each song
- **Backend:** YouTube Music `like` / `unlike` commands
- **State:** Persisted to user's Liked Songs playlist
- **Deferral:** Phase 5

### 6.3 Save/Create Playlists
- **UI:** "Save to Playlist" dropdown or modal
- **Backend:** YouTube Music `create_playlist`, `add_songs` commands
- **Deferral:** Phase 5

### 6.4 Edit Playlist Metadata
- **UI:** Modal for cover art + description
- **Backend:** YouTube Music `update_playlist` command
- **Deferral:** Phase 5

### 6.5 Volume Bar in Lyrics Mode
- **UI:** Vertical volume slider on right side when lyrics showing
- **Implementation:** Already have volume slider, just need to position it
- **Can do:** Early in Phase 4 (1 day work)

### 6.6 Playback Speed Control
- **UI:** Speed menu button in player controls (after volume)
- **Implementation:** Native HTML5 `audio.playbackRate` API
- **Code:** 1 line to change rate, 20 lines for UI
- **Can do:** Very early in Phase 4 (1-2 days work)
- **Priority:** HIGH (users love this feature)

---

## 7. Implementation Priority (Phase 4)

| Item | Priority | Effort | Timeline |
|------|----------|--------|----------|
| Setup screens | CRITICAL | 2 days | Dec 6-8 |
| Settings page | CRITICAL | 4 days | Dec 8-12 |
| Mobile layout | HIGH | 2 days | Dec 12-14 |
| Playback speed | HIGH | 1 day | Dec 14-15 |
| Volume in lyrics | MEDIUM | 0.5 day | Dec 15 |
| Artist logos | OPTIONAL | 2 days | Dec 15-17 |
| Spotify Canvas | OPTIONAL | 2 days | Dec 17-19 |
| Testing & polish | CRITICAL | 1 day | Dec 19-20 |
| Follow button | DEFER | — | Phase 5 |
| Like songs | DEFER | — | Phase 5 |
| Playlists | DEFER | — | Phase 5 |

**Total Effort:** ~14 days (with optional items)

---

## 8. File Structure

```
src/
├── views/
│   ├── Setup.tsx                    # First-run welcome screens
│   ├── Settings.tsx                 # Full settings page
│   ├── LibraryMobile.tsx            # Mobile layout variant
│   └── [existing views]
│
├── features/
│   ├── setup/
│   │   ├── useSetup.ts              # Setup state hook
│   │   └── SetupWizard.tsx
│   │
│   ├── settings/
│   │   ├── useSettings.ts            # Settings state hook
│   │   ├── LyricsSettings.tsx
│   │   ├── PlaybackSettings.tsx
│   │   ├── CacheSettings.tsx
│   │   ├── AppearanceSettings.tsx
│   │   └── AdvancedSettings.tsx
│   │
│   ├── playbackSpeed/
│   │   ├── usePlaybackSpeed.ts       # Speed hook
│   │   └── SpeedControl.tsx
│   │
│   ├── artistLogo/
│   │   ├── useArtistLogo.ts          # Refractify integration
│   │   └── ArtistLogo.tsx
│   │
│   ├── spotifyCanvas/
│   │   ├── useSpotifyCanvas.ts       # Canvas integration
│   │   └── SpotifyCanvas.tsx
│   │
│   └── [existing features]
│
├── core/
│   ├── settings/
│   │   └── settings.ts               # Settings storage/retrieval
│   └── [existing]
│
└── App.tsx                           # Add setup check, mobile detection
```

---

## 9. Testing Strategy

**Unit Tests:**
- Settings state management
- Setup flow logic
- Playback speed calculations
- Mobile breakpoint detection

**Integration Tests:**
- Settings persist across app reload
- Setup only shows on first launch
- Mobile layout responds to window resize
- Playback speed changes audio rate

**Manual Tests:**
- Setup flow end-to-end
- Settings changes apply immediately
- Mobile layout on portrait window
- Playback speed with lyrics sync
- Artist logos load correctly
- Canvas plays when available

---

## 10. Git Commits

Each feature gets its own commit for clarity:

1. `feat: add first-run setup wizard (color, signin)`
2. `feat: add full settings page with sections`
3. `feat: add playback speed control`
4. `feat: add mobile responsive layout`
5. `feat: add volume slider in lyrics mode`
6. `feat: add artist logo integration (Refractify)`
7. `feat: add Spotify Canvas support`
8. `fix: improve settings performance and UX`
9. `test: add comprehensive tests for Phase 4`

---

## 11. Deferred to Phase 5

- Follow/unfollow artist buttons
- Like songs
- Create playlists
- Edit playlist metadata
- Add songs to playlists

These are user engagement features that can wait until after setup and core settings are complete.

---

## 12. Success Criteria

✅ Users see setup wizard on first launch  
✅ Setup stores preferences persistently  
✅ Settings page has all 5 sections working  
✅ Lyrics provider order is drag-reorderable  
✅ Playback speed changes audio rate (0.75x-2.0x)  
✅ Mobile layout works on portrait windows  
✅ All changes persist across app reload  
✅ 112+ tests passing (at least)  
✅ Zero TypeScript errors  
✅ Zero ESLint warnings  
✅ Code follows existing patterns and style  

