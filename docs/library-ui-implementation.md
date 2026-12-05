# Library UI Implementation

## Overview

This document describes the Library view implementation for Malice, completed as part of the UI redesign phase. The Library component provides a comprehensive interface for browsing and managing user music libraries, with support for playlists, songs, artists, and albums.

## Implementation Details

### Component Structure

The Library component (`src/views/Library.tsx`) is a stateful React component that manages:

1. **Tab Navigation**: Playlists, Songs, Artists, Albums
2. **View Controls**: Filter input, sort dropdown, grid/list toggles
3. **Content Display**: Tab-specific grid and table layouts
4. **Empty States**: Contextual messaging for empty collections

### Tab Views

#### Playlists Grid
- Displays playlists as colorful cards
- Shows playlist name and track count
- Hover action menu (···) for future context menu implementation
- Gradient placeholder artwork for styling consistency

#### Songs Table
- Detailed tabular layout following design system
- Columns: index, title (with artwork), album, date added, duration, like button
- Play/Shuffle all buttons with song metadata summary
- Track-level play actions (via clickable title)
- Like button for each track

#### Artists Grid
- Circular avatar layout
- Groups artists from track data
- One representative image per artist (first track featuring that artist)
- Clean, minimal presentation

#### Albums Grid
- Square card layout with artwork
- Shows album name, artist, and year
- Responsive grid with consistent spacing
- Based on track metadata (album field)

### Design System Compliance

The implementation follows all design system tokens from `docs/design-system.md`:

- **Colors**: Warm grays (`#1B1B1F`, `#28272E`), coral accent (`#FF664D`)
- **Typography**: System font stack, appropriate sizing and weight per element
- **Layout**: Consistent padding, gap spacing (6px, 8px, 12px, 16px, 18px)
- **Components**: 6-10px border radius, hairline borders (`rgba(255,255,255,0.07)`)
- **Interaction**: Hover states, focus indicators, smooth transitions

### Styling

CSS is organized in `src/App.css` with a dedicated Library section:

```css
/* Key CSS classes */
.library-view                  /* Main container */
.library-header               /* Title + New Playlist button */
.library-tabs                 /* Tab navigation */
.library-controls             /* Filter, sort, view toggles */
.library-content              /* Active tab content */

/* Tab-specific layouts */
.playlist-grid                /* Cards in grid */
.songs-table-container        /* Table with toolbar */
.artists-grid                 /* Circular avatars */
.albums-grid                  /* Square cards */
```

### Accessibility

- All buttons have `aria-label` attributes
- Tab navigation uses `aria-current="page"` for active state
- Proper heading hierarchy (h1 for library title, h3 for items)
- Interactive elements are keyboard navigable
- Focus indicators follow design system standards
- Form inputs have associated labels

### Testing

Test file: `src/views/Library.test.tsx`

**Coverage** (11 tests, all passing):
- Header rendering and structure
- Tab navigation and counts
- Playlist card display
- Filter and sort controls
- New playlist button
- Accessibility attributes
- Empty state messaging
- Proper CSS class application

**Testing approach**: Uses `renderToStaticMarkup` to verify markup structure and content rendering, consistent with project testing patterns.

## Integration Notes

### Not Yet Implemented

The following features are placeholder/future work:

1. **Filter/Sort Functionality**: Input fields exist but handlers not wired
2. **View Toggle**: Grid/list switch button not functional yet
3. **New Playlist Button**: Button exists, action handler not implemented
4. **Context Menus**: Card menu button (···) renders but no menu implementation
5. **Like Button**: Renders but no backend storage
6. **Track Playback**: `onPlayTrack` callback exists but needs parent component integration

### Integration Requirements

To use this Library component in the App, wire it to:

1. **Library Data**: 
   ```typescript
   const { library } = useLibrary();
   <Library 
     tracks={library.tracks}
     playlists={library.playlists}
   />
   ```

2. **Playback Actions**:
   ```typescript
   onPlayTrack={(trackId) => player.playTrack(library.tracks.find(t => t.id === trackId))}
   onPlaylist={(playlistId) => { /* queue playlist */ }}
   ```

3. **State Management**: Currently stateless tab selection; could be lifted to App state or URL params for persistence

### Data Model Dependencies

Relies on existing library types from `src/core/library/types.ts`:
- `Track`: id, title, artist, album, durationSec, source, artUrl, addedAt
- `Playlist`: id, name, trackIds

No new types or data structures were introduced.

## Performance Considerations

- Lazy loading on images (`loading="lazy"`)
- CSS Grid with `auto-fill` for responsive layouts
- No unnecessary re-renders of tab content (conditional rendering via activeTab state)
- Table uses semantic HTML for semantic weight

## Browser/Platform Support

- Both Windows and macOS (equal priority)
- Uses standard Web APIs and CSS Grid
- No browser-specific workarounds needed
- Respects prefers-reduced-motion preference

## Known Limitations

1. **Artist/Album Deduplication**: Currently deduplicates by name only; YouTube tracks with same album/artist from different sources show as one
2. **Performance at Scale**: Not tested with libraries >1000 tracks; virtualization may be needed
3. **Sorting**: Sort dropdown renders but doesn't actually sort
4. **Search**: Filter input renders but doesn't actually filter
5. **Image Fallback**: No fallback when artUrl is null; placeholder color would improve UX

## Future Enhancements

1. Connect filter/sort to actual data processing
2. Implement context menus for playlist/track actions
3. Add drag-and-drop for reordering playlists/queue
4. Implement like/unlike with persistence
5. Add playlist editing (rename, description, collaborative)
6. Virtualization for large libraries
7. URL-based routing for deep linking to playlists/artists
8. Statistics (listening time, top artists, recently played)

## Code Review Checklist

- [x] TypeScript builds without errors
- [x] All tests pass (11/11)
- [x] ESLint passes (zero warnings)
- [x] Follows design system tokens
- [x] Accessibility requirements met
- [x] No React import violations (component is in views/)
- [x] Consistent with existing code style
- [x] CSS organized and namespaced
- [x] Empty states handled
- [x] Responsive layout

## Related Files

- Component: `src/views/Library.tsx`
- Tests: `src/views/Library.test.tsx`
- Styles: `src/App.css` (`.library-*` section)
- Design: `docs/design-system.md`, `docs/ui-direction.md`
- Types: `src/core/library/types.ts`
- Icons: Updated `src/views/AppShell.tsx` with grid/list icons
