<div align="center">
  <img src="src-tauri/icons/icon.png" alt="JlocalMusic Logo" width="120"/>
  <h1>JlocalMusic Music Player</h1>
</div>

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-blue.svg)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev)

<div align="right">
  <a href="README-zh.md">🇨🇳 中文</a>
</div>

A local music player built with Tauri 2 + React 19, focused on a clean and efficient local music management experience.

## 📦 Download & Release Packages

Latest installers are published on [GitHub Releases](https://github.com/JereoZero/JMusic/releases):

- **macOS (Apple Silicon)**: `JlocalMusic_<version>_aarch64.dmg`
- **Windows (x64)**: `JlocalMusic_<version>_x64-setup.exe`

Local release builds are collected in the git-ignored `out/` directory at the repository root, solely for uploading to GitHub Releases. Build each installer on its target OS: `.dmg` on macOS and NSIS `.exe` on Windows (see [CONTRIBUTING.md](CONTRIBUTING.md#-version-release-maintainers)).

## 📸 Screenshots

> Captured from the macOS build **v1.5.1** and kept for layout reference; some UI details may differ from the current **v1.16.2** release.

<div align="center">
  <p><b>🎵 Main Views</b></p>
  <table>
    <tr>
      <td><img src="screenshots/liked-view.jpg" alt="Liked page with the current track highlighted, Play All and Now Playing locate, plus synced lyrics in the player bar" width="420"/></td>
      <td><img src="screenshots/local-library.jpg" alt="Local music page with track list, play counts, multi-select and search" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Liked</b> — current track highlight · Play All · Now Playing locate</sub></td>
      <td align="center"><sub><b>Local Music</b> — play counts · multi-select · search</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/albums-view.jpg" alt="Albums page with album grid, artist / album switch, sorting and search" width="420"/></td>
      <td><img src="screenshots/artists-view.jpg" alt="Artists page with artist avatar grid, song and album counts" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Albums</b> — album grid · artist / album switch · sorting &amp; search</sub></td>
      <td align="center"><sub><b>Artists</b> — artist avatars · song / album counts · search</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/playlists-view.jpg" alt="Playlists page with cover grid, song counts and new playlist" width="420"/></td>
      <td><img src="screenshots/history-view.jpg" alt="Play history page with current track pinned and search" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Playlists</b> — cover grid · song counts · create / reorder</sub></td>
      <td align="center"><sub><b>History</b> — current track pinned · play counts · search</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/hidden-view.jpg" alt="Hidden page with hidden tracks managed in one place and easy restore" width="420"/></td>
      <td><img src="screenshots/lyrics-page.jpg" alt="Lyrics page with cover, track info and synced lyrics, plus font-size controls" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Hidden</b> — manage hidden tracks · restore anytime</sub></td>
      <td align="center"><sub><b>Lyrics page</b> — cover + synced lyrics · − / + font size</sub></td>
    </tr>
  </table>

  <p><b>📀 Detail Pages</b></p>
  <table>
    <tr>
      <td><img src="screenshots/album-detail.jpg" alt="Album detail page with cover, song count, total duration, liked count and track list" width="280"/></td>
      <td><img src="screenshots/artist-detail.jpg" alt="Artist detail page with avatar, song count, album count, Play All and track list" width="280"/></td>
      <td><img src="screenshots/playlist-detail.jpg" alt="Playlist detail page with add songs, export, rename, delete and track list" width="280"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Album detail</b> — Play All · track list</sub></td>
      <td align="center"><sub><b>Artist detail</b> — album count · track list</sub></td>
      <td align="center"><sub><b>Playlist detail</b> — add songs · export / manage</sub></td>
    </tr>
  </table>

  <p><b>🎤 Full-screen Lyrics Styles 1–4</b></p>
  <table>
    <tr>
      <td><img src="screenshots/lyrics-style-1.jpg" alt="Full-screen lyrics style 1: Original glass stage, vinyl, info card and lyric card" width="420"/></td>
      <td><img src="screenshots/lyrics-style-2.jpg" alt="Full-screen lyrics style 2: full-screen flat layout with extra-large current line and album-color backdrop" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Style 1 · Original</b> — glass stage · vinyl · info card</sub></td>
      <td align="center"><sub><b>Style 2 · Full-screen Flat</b> — extra-large current line · album-color backdrop</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/lyrics-style-3.jpg" alt="Full-screen lyrics style 3: Flat FX with numbered lyrics, spotlight highlight and sweep effect" width="420"/></td>
      <td><img src="screenshots/lyrics-style-4.jpg" alt="Full-screen lyrics style 4: Wild Flat with extra-large current line and fewer context lines" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Style 3 · Flat FX</b> — numbered lyrics · spotlight highlight</sub></td>
      <td align="center"><sub><b>Style 4 · Wild Flat</b> — extra-large current line · fewer context lines</sub></td>
    </tr>
  </table>

  <p>
    <img src="screenshots/lyrics-queue-panel.jpg" alt="Play queue side panel overlaying the lyrics page" width="860"/><br/>
    <sub><b>📋 Play Queue</b> — side panel with current track highlight, queue filter, clear and quick remove</sub>
  </p>

  <p><b>🎨 Six Themes (same track for comparison)</b></p>
  <table>
    <tr>
      <td><img src="screenshots/theme-plane-1.jpg" alt="Plane 1 theme: solid album-color background" width="420"/></td>
      <td><img src="screenshots/theme-plane-2.jpg" alt="Plane 2 theme: slightly brighter than Plane 1 with darkened top-right corner" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Plane 1</b> — solid album-color background</sub></td>
      <td align="center"><sub><b>Plane 2</b> — slightly brighter · darkened top-right</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/theme-gradient-1.jpg" alt="Gradient 1 theme: near-black top-left with very faint album color bottom-right" width="420"/></td>
      <td><img src="screenshots/theme-gradient-2.jpg" alt="Gradient 2 theme: dark top-left with album color showing bottom-right" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Gradient 1</b> — near-black top-left · faint album color bottom-right (first-run default)</sub></td>
      <td align="center"><sub><b>Gradient 2</b> — dark top-left · album color bottom-right</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/theme-blur-1.jpg" alt="Blur 1 theme: heavily blurred cover with a deep dark tone" width="420"/></td>
      <td><img src="screenshots/theme-blur-2.jpg" alt="Blur 2 theme: lightly blurred cover, bright and airy" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub><b>Blur 1</b> — heavily blurred cover · deep dark tone</sub></td>
      <td align="center"><sub><b>Blur 2</b> — lightly blurred cover · bright and airy</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/theme-liquid-glass.jpg" alt="Liked page with liquid glass enabled: surfaces and controls keep the theme color with glass highlights" width="860"/><br/>
    <sub><b>💧 Liquid Glass</b> — standalone toggle that layers over any theme and follows the theme color (marked “Beta” in Settings)</sub>
  </p>

  <p>
    <img src="screenshots/settings.jpg" alt="Settings → Interface: Theme Settings first with six theme previews and Liquid Glass marked Beta" width="860"/><br/>
    <sub><b>⚙️ Settings · Interface</b> — Theme Settings first (six previews and Liquid Glass marked “Beta”), followed by accent color and UI scale; tabs for General / Interface / Agent / Guide / Debug</sub>
  </p>

  <p><b>🪟 Mini Floating Mode</b></p>
  <table>
    <tr>
      <td><img src="screenshots/mini-cover.png" alt="Mini mode showing only the album cover, hover reveals title and playback controls" width="240"/></td>
      <td><img src="screenshots/mini-lyrics.png" alt="Mini mode showing three lines of synced lyrics" width="240"/></td>
    </tr>
    <tr>
      <td align="center"><sub>Cover only (hover reveals title + playback controls)</sub></td>
      <td align="center"><sub>Three-line synced lyrics (right-click to toggle lyrics / open queue)</sub></td>
    </tr>
  </table>
</div>

## ✨ Features

- 🚀 **Lightweight & Fast** — Tauri 2 + React 19 + Rust, small bundle, quick startup, and a native dark UI on macOS and Windows
- 🎵 **Local Playback** — focused on native playback of your local music library; see the in-app release notes in Settings for the formats added in each version
- 🎤 **Lyrics Support** — LRC files and embedded lyrics, auto-scroll, click/drag to seek, ±5 s offset tuning, font-size − / + buttons, clickable artist / album names, and clicking anywhere in the bottom-left track info block (cover / title / artist / current lyric) opens the lyrics page
- 🌌 **Lyrics Page & Full-screen Lyrics** — the regular lyrics page shows cover and synced lyrics; the top-right fullscreen button opens full-screen lyrics over the sidebar and player bar with four switchable styles (**Style 1 Original / Style 2 Full-screen Flat / Style 3 Flat FX / Style 4 Wild Flat**); four dots at the bottom-right switch styles, and the first item in the full-screen right-click menu returns to the regular lyrics page
- 🪟 **Mini Floating Mode** — click the logo to shrink into a floating album-art card (max 800×800); hover reveals title and playback controls, three-line synced lyrics wrap instead of truncating, all four play modes match the main player, entering / leaving mini mode uses a subtle transform-and-opacity transition, and maximizing / going full-screen returns to the main window
- ▶️ **Playback Modes** — list playback, repeat-one, shuffle, and **Hot Shuffle** (weighted toward frequently played tracks: play count &gt;50 weighs 2×, &gt;200 weighs 3×, capped at 3×); hovering the Hot Shuffle button for 0.5 s explains the weighting
- 🎚️ **Playback Quality** — Gapless playback (pre-decoded next track scheduled before the end), ReplayGain (Off / Track / Album), audio output device picker, scroll-to-seek and scroll-to-volume
- ❤️ **Library Management** — Liked songs, play history (current track pinned at the top), hidden songs, play counts shown in Local Music, multi-folder and secondary-folder links, drag-and-drop import (files or folders outside the main library are linked as secondary folders automatically), incremental scanning with progress and cancel, optional adaptive folder watch, and automatic cleanup
- 💿 **Albums & Artists** — the Artists view opens first on the Albums page; grouped by album + artist, sortable by song count or name with search; open a detail page to browse tracks, locate the current song, and play the whole album or artist
- 🧑‍🎤 **Artist Avatars** — cached in `<Music Folder>/.jlocal/artist_avatars/`; when no artist image is available, the card falls back to the previous album cover, then to a tonal placeholder icon; right-click an artist card or artist detail avatar → "Change artist avatar cover…" to pick one of that artist's album covers (or reset to default), persisted in the library database
- 📚 **Playlists** — persistent create / rename / duplicate / delete, reorder by dragging cards or using the context menu, and set custom covers; the add-to-playlist popover lists **Liked** first and keeps wheel scrolling inside the playlist options; search the library to add songs, remove tracks individually or in bulk, and **Play All** follows the current play mode (list mode starts from the first track when the current track is in the list; shuffle / hot shuffle / repeat-one start from a random track)
- ✅ **Batch Selection** — explicit multi-select mode, row checkboxes, Cmd/Ctrl-click and Shift-range; select all / invert / clear; batch like / unlike, hide / restore, add to queue, add to playlist, and remove from playlist
- 🔍 **Search** — pinyin and initials matching, multi-keyword AND queries across title / artist / album / playlist, matched-text highlighting, and a "matched X / Y" count
- ⌨️ **Command Palette & Shortcuts** — Cmd/Ctrl+K opens the command palette, Cmd/Ctrl+/ shows the keyboard-shortcut reference, and global hotkeys cover playback, search, lyrics, mini mode and settings; the Settings → Guide tab summarizes common workflows
- 🗂️ **Data & Backup** — the library database and artist avatar cache live inside `<Music Folder>/.jlocal/`; cross-platform backup / restore (Windows ↔ macOS) includes secondary-folder links and keeps likes, hidden tracks, playlists, play counts and play history; missing songs can be relocated to a new folder; automatic pre-upgrade database backups keep the most recent 8 copies, and manual backups can be created from Settings
- 🌐 **Chinese / English UI** — switch instantly in Settings → General → Language; translations cover navigation, lists, menus, lyrics, mini mode, dialogs and settings, and persist across restarts
- 🎨 **Theme & Interface** — Theme Settings offers six full-window themes (**Plane 1 / Plane 2 / Gradient 1 / Gradient 2 / Blur 1 / Blur 2**) plus a standalone **Liquid Glass** toggle (all marked “Beta”); Blue / Orange / Neon Green presets, custom color picker, Follow Album theme and a “Logo follows theme color” toggle, UI scaling 0.7×–1.3×, Material 3 Expressive layout, header-icon tooltips, an optional macOS native material background (Developer mode, with fallback), and a **Now Playing** locate button in list, album, artist and playlist views
- 🧩 **Independent Play Queues** — each view (Local / Albums / Playlists / Liked / Hidden / History) keeps its own queue; clicking a row updates the current index instead of reshuffling
- 🖥️ **System Integration** — system media keys and Now Playing track switching on Windows / macOS (see the dedicated section below), a macOS Dock “Show Main Window” action, tray menu with optional close-to-tray, autostart switch, audio file association, and single-instance lock
- 🩺 **Diagnostics** — persistent log file, crash and frontend error capture, one-click "Export Diagnostics", and "Copy error info" on the error screen
- 🔒 **Privacy First** — library data, playlists, play counts and caches stay on your machine; no account is required

## ⚡ Performance & Responsiveness

From the v1.12 / v1.13 performance baseline to v1.15.4, optimization work has focused on library scanning, first-screen covers, view switching and lyric sidecar lookup — the places that previously made you wait. Most loading and browsing paths are roughly 1.5–2.5× faster, with first-screen covers showing the biggest gain. Based on same-method Windows development-machine benchmarks:

- **Covers appear sooner**: when first entering Local, Albums, History and similar views, first-screen covers are ready in about 0.05–0.12 s instead of 0.33–0.44 s — roughly 70%–86% less waiting, and far less of the empty-card-then-cover-pop-in feeling.
- **Snappier view switching, fewer hitches**: hot-switching top-level views drops paint P95 from about 113–115 ms to 53–70 ms, estimated dropped frames from about 18–22 to 4–6 per round, and the longest frame gap from about 56–61 ms to 33–39 ms.
- **Faster large-library loads and drags**: on a 141-track FLAC library, initial import scan goes from 12.22 s to 8.16 s; first-screen content readiness from 2.10 s to 1.55 s and first drag start from 14.58 s to 10.40 s; with an existing library and empty cache, the first screen goes from 9.94–10.67 s to 3.91–3.97 s and first drag from 7.55–8.19 s to 2.59–2.69 s.
- **Efficiency, not brute force**: incremental scans skip unchanged files, sidecar lyric lookup uses a directory index, each unique cover is decoded once, only new or changed covers are prewarmed, and parallelism and caches are bounded; in the same UI benchmark, peak main-process memory dropped from about 174 MB to 149–163 MB.

> These are same-method development-machine measurements and rough estimates; actual speed varies with library size, disk, cache state and hardware.

## 🖥️ System Track Switching & Media Controls (Windows / macOS)

JlocalMusic integrates with system-level media controls on both Windows and macOS. No extra setup is needed — playback appears in the system media panel automatically:

- **macOS (MediaPlayer)** — play / pause, previous, next, stop and seek directly from Control Center, the Lock Screen, headset controls and keyboard media keys (F7 / F8 / F9); title, artist, album, playback state, progress and the current album artwork stay in sync.
- **Windows (SMTC)** — connected to the taskbar / Lock Screen media panel and keyboard media keys through System Media Transport Controls; play / pause, previous, next and stop work directly, with title, artist, album and playback state kept in sync.
- **System feedback on track changes** — skipping from the system panel or media keys immediately reflects back into the system Now Playing view; macOS also refreshes the album artwork.

## 🎼 Supported Formats

For supported formats and formats added in each release, check the in-app release notes under Settings → About → Version History.

> 💡 Primarily developed and tested on macOS Apple Silicon; Windows 10/11 is also supported (custom integrated window controls, SMTC media controls, single-instance lock, NSIS installer). Linux is not supported.

## 📦 Project Structure

```
Jlocal/
├── src/                    # Frontend (React 19 + TypeScript)
│   ├── api/                # Typed Tauri invoke wrappers
│   ├── app/                # Lazy view loading and app-level view helpers
│   ├── components/         # Reusable UI components (player, settings, song list, …)
│   ├── config/             # App config, themes, hotkeys, guide & in-app version history
│   ├── hooks/              # Playback, cover, lyrics, navigation & mini-window hooks
│   ├── i18n/               # Chinese / English translations
│   ├── stores/             # Zustand state stores
│   ├── styles/             # Global and lyrics styles
│   ├── types/              # TypeScript types (generated/ synced from Rust by ts-rs)
│   ├── utils/              # Search, sorting, platform & DOM helpers
│   └── views/              # Local / Liked / Albums / Playlists / Lyrics / Mini / Settings…
├── src-tauri/              # Backend (Rust)
│   ├── src/
│   │   ├── commands/       # Tauri commands grouped by domain
│   │   ├── database.rs     # SQLite (sqlx) facade + database/ domain modules
│   │   ├── player.rs       # kira playback: gapless, ReplayGain, DSD, output devices
│   │   ├── scanner.rs      # Incremental scanning & folder-watch integration
│   │   ├── metadata.rs     # Tags, embedded lyrics / covers & ReplayGain metadata
│   │   ├── thumbnail.rs    # Cover thumbnails & cache eviction
│   │   ├── cover_store.rs  # Cover file cache
│   │   ├── artist_avatar.rs# Artist avatar cache
│   │   ├── library_backup.rs # Cross-platform library backup / restore
│   │   ├── media_controls.rs # System media controls (macOS MediaPlayer / Windows SMTC)
│   │   ├── folder_watch.rs # Adaptive folder-watch polling
│   │   ├── tray.rs         # System tray
│   │   ├── app_log.rs      # Persistent logs & crash capture
│   │   ├── native_material.rs # macOS native material background
│   │   └── window_health.rs# Window resize safety
│   ├── icons/              # App icons
│   └── Cargo.toml
├── public/                 # Static assets
├── screenshots/            # README screenshots
├── scripts/                # Type generation, version sync, diagnostics & check scripts
├── out/                    # Local release installers (git-ignored)
└── docs/                   # Local architecture / feature / troubleshooting notes (git-ignored)
```

## 🚀 Development

### Prerequisites
- Node.js 18+ (CI uses Node.js 22) and npm
- Rust stable
- macOS (Apple Silicon): Xcode Command Line Tools
- Windows 10/11: Visual Studio Build Tools 2022 with the "Desktop development with C++" workload + WebView2

### Local Setup

```bash
# Clone repository
git clone https://github.com/JereoZero/JMusic.git
cd JMusic

# Install dependencies
npm install

# Development mode
npm run tauri:dev

# Build installers for the current platform
# macOS (.dmg + .app)
npm run tauri:build -- --bundles dmg
# Windows (NSIS .exe)
npm run tauri:build
```

### Release Packages (out/)

Release installers are collected in the repository-root `out/` directory, which is git-ignored and must not be committed:

- `out/JlocalMusic_<version>_aarch64.dmg`
- `out/JlocalMusic_<version>_x64-setup.exe`

Tauri installers must be built on their target OS. The current GitHub Actions workflow only builds the macOS arm64 installer and creates a draft release when a `v<version>` tag is pushed; the Windows installer must be built locally on Windows with `npm run tauri:build` and copied into `out/`. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full release flow.

### Common Commands

```bash
npm run dev           # Frontend development
npm run typecheck     # Type checking (standard edition)
npm run typecheck:pro # Type checking (Pro edition)
npm run typecheck:all # Type checking (standard / Pro / Aura)
npm test              # Run the Vitest suite once
npm run test:watch    # Run tests in watch mode
npm run test:pro      # Run the Vitest suite in Pro mode
npm run test:aura     # Run the Vitest suite in Aura mode
npm run test:all      # Run standard / Pro / Aura test suites in sequence
npm run lint          # Linting
npm run format:check  # Prettier check
npm run check         # Standard: typecheck + lint + format:check + tests
npm run check:pro     # Pro: typecheck + tests (run after check, or use check:both)
npm run check:aura    # Aura: typecheck + tests
npm run check:both    # Standard + Pro; shared lint/format checks run once
npm run check:frontend # Full frontend checks for standard / Pro / Aura
npm run check:arch    # Runtime circular-dependency check for production frontend code
npm run check:rust    # Rust fmt / clippy / tests
npm run check:rust:all # Rust fmt / clippy / tests for standard / Pro / Aura
npm run gen:types     # Regenerate TypeScript types from Rust
npm run check:all     # All three frontend editions + architecture + workflow + Rust checks
```

## 🛠️ Built With

This project uses the following open source libraries:

### Frontend
- [React](https://react.dev) - UI Framework (MIT)
- [TypeScript](https://www.typescriptlang.org) - Programming Language (Apache 2.0)
- [Tailwind CSS](https://tailwindcss.com) - CSS Framework (MIT)
- [Zustand](https://zustand-demo.pmnd.rs) - State Management (MIT)
- [Lucide React](https://lucide.dev) - Icons (ISC)
- [sonner](https://sonner.emilkowal.ski) - Toast Notifications (MIT)
- [colorthief](https://github.com/lokesh/color-thief) - Color Extraction (MIT)
- [react-hotkeys-hook](https://github.com/JohannesKlauss/react-hotkeys-hook) - Keyboard Shortcuts (MIT)
- [@tanstack/react-virtual](https://tanstack.com/virtual) - Virtualized Lists & Grids (MIT)
- [framer-motion](https://www.framer.com/motion/) - Motion & Transitions (MIT)
- [lrc-file-parser](https://github.com/zhongshangwu/lrc-file-parser) - Lyrics Parsing (MIT)
- [pinyin-pro](https://github.com/zh-lx/pinyin-pro) - Pinyin Matching (MIT)
- [es-toolkit](https://es-toolkit.slash.page) - Utilities (MIT)
- [Vite](https://vitejs.dev) - Build Tool (MIT)
- [Vitest](https://vitest.dev) - Testing Framework (MIT)

### Backend
- [Tauri](https://tauri.app) - Desktop Framework (MIT/APACHE-2.0)
- [Rust](https://www.rust-lang.org) - Programming Language (MIT/APACHE-2.0)
- [kira](https://docs.rs/kira/) - Audio Playback (MIT)
- [Symphonia](https://github.com/M0Rf30/Symphonia) - Audio Decoding, DSD fork (MPL 2.0)
- [cpal](https://github.com/RustAudio/cpal) - Audio Output & Device Enumeration (Apache-2.0)
- [lofty](https://docs.rs/lofty/) - Audio Metadata (MIT)
- [sqlx](https://github.com/launchbadge/sqlx) - Database (MIT/APACHE-2.0)
- [tokio](https://tokio.rs) - Async Runtime (MIT)
- [walkdir](https://github.com/BurntSushi/walkdir) - File Traversal (Unlicense/MIT)
- [rayon](https://github.com/rayon-rs/rayon) - Parallel Iteration (MIT/Apache-2.0)
- [image](https://github.com/image-rs/image) - Image Processing (MIT/Apache-2.0)
- [tracing](https://github.com/tokio-rs/tracing) - Logging (MIT)
- [chardetng](https://docs.rs/chardetng/) - Encoding Detection (MIT/APACHE-2.0)

## 📝 Version History

### v1.16.2 (2026-12-31)

- Main sidebar: the rail stays single-level; collapsed shows Liked, Playlists, Local and Artists, expanded shows Liked, Playlists, Local, Albums, Artists, History and Hidden; right-clicking empty space collapses or expands it, collapsed tooltips are repositioned, and nav pills are no longer clipped.
- Navigation and press feedback: sidebar nav, album cards and playlist cards get press-and-release rebound; Albums and Artists become separate entries, clicking an artist in album detail opens a standalone artist view with back navigation, and clicking the active Albums entry returns to the grid root.
- View switching: top-level view changes drop the full-page enter animation and opacity fade, keeping headings and list text fixed; album detail keeps its entrance motion.
- Covers and avatars: cache and loading logic is consolidated into standalone services to reduce duplicate loads and flicker.

### v1.16.1 (2026-12-30)

- Windows mini liquid glass: reworked the refraction material and improved glass button edge clarity with a directional top-left rim highlight; the mode icon is now pure white, the like button follows the accent color with a new like animation, and hover/press feedback is filled in.
- Windows mini lyrics & scrims: removed the large-radius black shadow behind lyric text and added multi-level scrim test HUD controls; a temporary Mini Scrim Test card is available under Settings → General.

### v1.16.0 (2026-12-30)

- Lyrics: the standard full-screen lyrics menu is streamlined to 1 (Light Field), 12 (Vinyl, test tier) and 6 (Apple style); Pro keeps its existing styles and adds 12 (Vinyl, test tier), which Agent can also switch to.
- Lyrics & cover motion: continuous cover transitions now connect the standard lyrics page with full-screen lyrics and Aura mini with full-screen lyrics, and the blurry large-cover flight on the standard lyrics page is fixed; song-row hover actions fade in and out, and playlist pickers wait for context menus to exit before opening to avoid a brief overlay flash.
- Library & covers: sidebar, album detail and playlist covers reuse cached fallback images, and cover warmup/fallback skips songs with unsupported placeholder formats so first loads show fewer missing covers.
- Settings: keyboard shortcuts move to About & Help → Usage Guide with a trimmed list of 8 common shortcuts; the two first-use prompts now sit side by side, the "Copy for AI to fix" button stands out more, controls align to the right, and Advanced on Playback plus Advanced maintenance on General become buttons.
- Test builds use the window title "测<编号>-<序号>" to tell multiple test instances apart (release builds keep the normal title).

### v1.15.8 (2026-12-30)

- Settings redesign: the sidebar now splits into General / Interface / Playback, with Debug and About & Help pinned at the bottom and all items sharing the same width; explanations for language, shortcuts and more move to hover tooltips with tighter copy; Advanced maintenance sits at the bottom of General, AutoMix is pinned to the top of Playback, ReplayGain moves under Advanced, and gapless playback is always on.
- Interface & themes: background themes return to the long-card layout; Liquid Glass Texture is marked Pre-Alpha while the other four themes are Beta; AutoMix is marked Pre-Alpha.
- Pro AutoMix: upgraded beat/key-locked transitions with structure analysis and candidate scoring, restoring original speed when a transition ends; presets now use plain duration and frequency names; a Producer Mode (Beta) switch is added to the lyrics context menu.
- Toast shape: standard / Pro bottom-right toasts are slimmer, with the same content and position.

### v1.15.7 (2026-12-30)

- Lyrics Style 1 P4: refined the light-field left info and controls layout; long titles truncate in the side column while the top pill keeps the full title, and long lyric lines and multi-artist metadata no longer overflow; previous/next restore the classic double-triangle icon.
- Lyrics Style 6: resolved the conflict between album-cover hover and play/pause scaling so pressing no longer shrinks it, with smoother pause settle and resume bounce; the blurred background now uses a pre-blurred PNG with a subtle grain layer to reduce banding in dark areas.

### v1.15.6 (2026-12-30)

- Settings "Software update": a dedicated software update card now sits below About, showing the current version, a primary "Copy for AI to update" button and a secondary "Check for updates" action; failed checks show an actionable hint instead of a technical error.
- About: the GitHub repository URL is shown with a "Copy repository URL" button so you can paste it into your browser yourself.

### v1.15.5 (2026-12-30)

- Lists & queue: removing songs, deleting cover-grid cards and clearing the queue now keep a departing ghost with remaining items shifting into place and an empty-state fade-in, so removals no longer snap.
- Overlays: the drag-and-drop import overlay gains enter/exit transitions; the lyrics font menu, queue more menu, theme color picker overlay and Aura fallback context menu share unified exit transitions.

### v1.15.4 (2026-12-30)

- Overall performance: from the v1.12/v1.13 baseline to this release, most loading and browsing paths are roughly 1.5–2.5× faster, first-screen covers roughly 3–7× faster, and view-switch dropped frames down by about 70%; on a 141-track library the initial scan drops from about 12.2 s to 8.2 s, and with an existing library and empty cache the first screen drops from about 10 s to around 4 s and first drag from about 7.5–8.2 s to 2.6–2.7 s. The gains come from less repeated scanning and lookup, shared cover decoding and bounded parallelism, without raising peak memory.
- Library & covers: incremental scans reuse directory enumeration metadata to avoid extra work on unchanged files; cold start and the first screens of albums, artists and playlists prewarm and wait for covers to be ready, reading thumbnails in parallel batches for fewer missing or low-resolution covers and shorter waits; sidecar lyric lookup now uses a directory index to reduce library loading overhead.
- Aura (Beta): further trimmed main-window-only backend capabilities for a leaner standalone footprint, with unused native Swift components removed from the macOS bundle; fixed the New Playlist popover being clipped at the bottom in compact Mini windows.
- Playback & exit: fixed a click/pop or stutter at the end of music when quitting; active and queued tracks now fade out smoothly with the audio buffer flushed before exit.

### v1.15.3 (2026-12-30)

- Lyrics: full-screen Style 1's P4 light-field background now derives a warm/accent two-color light field from album cover colors and crossfades backgrounds and text transitions in sync when switching tracks.
- Interface motion: loading skeletons crossfade briefly into content; clear-search, queue-filter clear, UI-scale and play-mode icons gain micro-state feedback.
- Mini: keeps the Windows bottom-right-only resize hot zone and restores macOS native Mini's dedicated hover scrim and lyrics shading.

### v1.15.2 (2026-12-29)

- Lyrics: full-screen Style 1 now uses the P4 light-field console-first layout, with the cover and a frameless console (title, artist/album, previous/play/next, progress and timestamps) on the left and a glass lyrics panel on the right.
- Interface motion: settings tabs and album/artist segmented controls gain a sliding selected indicator; global search, song properties, context menus and playlist overlays gain unified enter and exit transitions.
- Lists & queue: multi-select checkmarks and playing-row states transition smoothly, with the selection toolbar holding its last frame before closing; playback queue filter changes fade in a fresh list, and removing a song keeps a departing ghost while remaining rows shift.

### v1.15.1 (2026-12-29)

- Interface & motion: connecting transitions and a shared cover feel for album, artist and playlist detail switches, neighbor hover coupling on card grids, smoother Now Playing long-distance scrolling with a subtle overshoot settle, and more continuous player-bar track text, single-line lyrics and cover transitions with less double-fade.
- Playback & lyrics: wheel inertia for the player-bar progress bar and lyrics pages (stopped immediately when clicking a lyric line on non-Windows platforms), plus a floating side-rail scrollbar while scrolling and smoother hover scaling.
- Windows Mini: the resize hot zone is limited to the bottom-right corner to prevent accidental resizing.
- Base formats: fixed Apple AAC (iTunSMPB) gapless metadata parsing for more reliable gapless playback.
- macOS: fixed the main window jumping on drag start and enabled complete ad-hoc signing for the .app bundle.

### v1.15.0 (2026-12-29)

- Lyrics Style 6 finalized: Style 6 variants converge into the single official Style 6 (shared by Standard and Pro), with 6.8° light 3D recline on background lines, a 3-character continuous transition band that straightens the current line character by character, a 114° diagonal sweep and a subtle top-edge bloom; the font-size and shortcut controls below the progress bar are removed, and old Style 6 sub-variant preferences migrate automatically.
- Windows Mini: fixed the Return and Like buttons being blocked by the resize hot zone, restoring hover and click feedback.
- Aura (Beta): empty libraries show a Choose Music Folder action in Mini on first launch and start playing local music after selection; libraries with music get a direct Play Local Music action; the app display name is unified as Aura (Beta).

### v1.14.8 (2026-12-29)

- macOS native Mini: hover and lyrics scrims now use the B edge-only treatment, with no mid-section mask and a lighter bottom gradient and text shadow in lyrics mode.
- Aura (Beta): the Mini context menu is now two-level, letting you switch playlists (Liked / Local / custom playlists) or pick the primary music folder under Settings → Choose folder and quietly rescan the library.

### v1.14.7 (2026-12-29)

- UI & motion: directional enter animations for main view switches; album/artist/playlist grids and detail pages share cover transitions and restore the current item on return; calmer detail cover interactions; elastic macOS native Mini ↔ main window transitions remember window position.
- Windows Mini & lyrics: Mini hover and lyrics scrims tuned to edge-only gradients; lyrics context menus and font-size buttons are unified across lyric pages, with menu height clamped to the viewport.
- Aura (Beta): dedicated entry and edition capability cleanup; full-screen lyrics reuse Standard styles and context menus; Mini context menu, toasts and playlist popover completed; fixed right-click failure, lyrics enter black flash and rounded-corner loss while dragging; Windows lyrics shows window controls while Mini remains a pure album card.
- Pro AutoMix: 3/4 and 6/8 meter detection with adaptive 2/4/8-bar phrases; per-deck low-pass filter handoff with short overlap entry, K-weighted loudness matching, dry-entry gain ramp, background library prewarm analysis and expanded offline evaluation.
- Base formats & covers: RF64/BW64 WAV with embedded tags and artwork, content-based metadata probing, lossy seek preroll, precise Vorbis/AIFF/ADTS endings and fast Xing/Info MP3 scanning; split foreground/background cover requests, restored invalidation warmup and faster initial folder-cover fallback.

### v1.14.6 (2026-12-29)

- Quieter update prompts: removed the Settings sidebar red dot and startup update check/toast; updates are checked silently only after you open Settings, with the indicator shown inside the General tab.
- About & updates: the copy button now reads “Copy prompt for AI”; the prompt asks AI to confirm your OS and architecture, check each product’s newest version that actually has a matching installer, and then explain whether an update is available and confirm how to install it.

### v1.14.5 (2026-12-29)

- Aura (Beta): added a listening-only preview that keeps only the Mini player and full-screen lyrics, can be installed alongside Standard and Pro, and shares the library and JlocalData.
- About & updates: Pro’s user-facing name is marked `(Beta)`; when an update is found, the app now copies an upgrade prompt so AI can explain product differences, check installed versions, and confirm how to upgrade or install.
- Lyrics: the context menu is now a compact two-column dashboard with 0.5s / 50ms / 1ms offsets; unified glass-pill feel for previous/next, play and font-size controls.
- Pro AutoMix & formats: adaptive vocal ducking, tempo-first track selection with persistent analysis cache, plus high-sample-rate M4A and gapless MP3/AAC playback.
- Performance & fixes: improved cover warm-up and scrolling loads, fixed a subpixel jump when leaving Windows Mini hover controls, and temporarily disabled Agent control and CLI (source retained).

### v1.14.4 (2026-12-29)

- Lyrics: fixed Apple Lyrics 6/7 backdrop layer tearing and rapid-skip queue ghosting; Pro adds finer 6-1-1 / 6-1-2 / 7-1 / 7-2 variants while Standard keeps Styles 1 and 6-1, with a refined capsule and top-left mark on Style 1.
- Pro formats: added experimental MKA and raw AC-3, E-AC-3, DTS and DTS-HD playback, with per-format switches under Settings → Debug → Developer Mode.
- Pro AutoMix: reduced filter resonance and telephone-like coloration in 3-1; 1-1, 1-2 and 1-3 now use a close-then-enter sequential handoff that preserves the outgoing track’s tail and ending.
- Playback & performance: progressive full-library cover warm-up, serialized background warm-up and custom artist-avatar warm-up reduce page-switch waiting and resource contention.
- Windows & macOS: fixed the Windows Pro installer icon and forced-uninstall prompt during upgrade; fixed macOS main-window dragging and added branded DMG backgrounds (light blue for Standard, deep blue for Pro).

### v1.14.3 (2026-12-29)

- Performance & navigation: reused persistent view elements and skipped unnecessary shell re-renders for smoother top-level switching; artist avatars are now invalidated only when they actually change after a scan or refresh.
- Interface feedback: removed legacy press-scale on cover play and Mini queue controls, smoothed sidebar collapse/expand motion, and updated the Windows Mini expand arrow to the bolder B9 style.
- macOS native Mini: refined the B5 expand button, back bounce and resize interactions, and rendered the cover on a dedicated layer to reduce flicker and tearing.
- Pro AutoMix: added 1-4, 3-3, 2-3, 2-4 and 4-2 modes, improved transition character, and added look-ahead limiting to reduce peaks and clipping.

### v1.14.2 (2026-12-28)

- Lyrics Style 6: added 6-1 / 6-2 word-by-word rise presets, with font-size menu and style-memory support.
- Lyrics Styles 6 & 7: refined the full-screen backdrop, exit-button and transport feedback, with adjusted outer ring sizes, sweep backdrop and word-by-word line motion.
- Lyrics view: unified hover and press feedback for transport, exit and “Back to current” controls, and corrected button positioning and fullscreen-toggle icon geometry.

### v1.14.1 (2026-12-28)

- Windows Pro: fixed a startup failure and ensured the window title displays JlocalMusic Pro correctly.
- Windows Mini: improved progress-bar layering and hover glow, softened the top/bottom scrims and lyric overlay, and reduced previous/next scaling feedback.
- Player & lyrics: fixed cover jitter when shrinking from hover zoom for smoother transitions in the player bar and lyrics view.
- Cover cache: after scanning or refreshing the library, only changed covers are refreshed to reduce blank flashes and reloads.

### v1.14.0 (2026-12-28)

- Pro formats: added playback and metadata support for APE, TAK, and MPC, with clear playback-failure feedback for truncated or invalid files.
- Windows Mini: refined click, double-click, edge-resize, and expand feedback, with adjusted hit areas to reduce accidental triggers.
- Interface interactions: unified hover-scale and press feedback for dialog and popover buttons.
- Pro AutoMix: expanded to four transition families — Smooth, Beat, Filter, and Cut — with multiple fine-tuned variants.
- Performance & experience: improved first entry into top-level views and settings rendering for smoother view switching with less redundant loading and rendering work.

### v1.13.7 (2026-12-28)

- Compatibility and stability: refined compatibility checks and folder refresh handling while keeping existing features and UI unchanged.

### v1.13.6 (2026-12-28)

- Logs & diagnostics: streamlined the Logs & Diagnostics section to a single “Copy Logs” button that copies system, persistent and operation logs plus recent crash reports for easier issue reports.
- Playlist UI: unified hover and press feedback for the new-playlist placeholder card.

### v1.13.5 (2026-12-28)

- Windows Mini: reworked mini-player glass and hover feedback, refined control layout, and added smooth queue scrolling that keeps the current track centered; stale toasts are cleared when entering or leaving Mini.
- Lyrics and queue fixes: fixed cached missing-lyrics results preventing newly added lyrics from appearing; fixed a brief audio blip when undoing a queue clear while paused; corrected the removed-track name in queue operation logs and cleaned up legacy Mini window size persistence.

### v1.13.4 (2026-12-28)

- Playback queue: optimized queue persistence so track changes only update a lightweight session snapshot, reducing repeated writes; the queue and current track restore after relaunch, and legacy queue snapshots migrate automatically.
### v1.13.3 (2026-12-28)

- Album browsing feedback: unified hover/press scaling for clickable stat pills on artist details, soft press feedback for browse/sort segmented filters, and consistent hover/press feedback for the clear-artist-filter button.
### v1.13.2 (2026-12-28)

- Hover feedback: unified hover and press feedback for lyrics page/menu buttons, playlist/artist cover picker thumbnails, and clear filter/search buttons across the queue and pages.
- Control feel fix: fixed custom scale factors being overridden by defaults, restoring the intended hover/press feedback for settings tabs, Apple lyric playback controls, Mini player, cover cards and other existing controls.
### v1.13.1 (2026-12-28)

- Apple lyrics styles: added Style 6 (available in both Standard and Pro) and Style 7 (Pro-only, with enhanced LRC word-level display), plus play/pause bounce with cover sync, full fade-out/fade-in track transitions, playback mode, like, font size, exit controls and sweep transitions.
- Lyrics fixes: Style 6/7 previous/next roll animation now affects only the clicked button; very low progress keeps a rounded minimum width; the full-screen "add to playlist" icon is better centered; Style 6/7 play glyph is larger, centered and free of the hover seam.
- Copy sync: Agent prompts and UI descriptions now reflect the Standard / Pro lyrics style availability.

### v1.13.0 (2026-12-28)

- Covers & avatars: cover fallback matches by the album's owning artist and syncs same-album state; cleaned deleted artist avatar caches, added corrupted-cover self-healing and broader cache invalidation after local refresh.
- Pro edition: Agent Control and Agent CLI are now Pro-only and no longer exposed in Standard.

### v1.12.5 (2026-12-28)

- Covers & avatars: cover fallback matches by the album's owning artist with normalized candidates, syncs same-album state and unifies batch fallback order; cleaned deleted artist avatar caches, added corrupted-cover self-healing and broader cache invalidation after local refresh.
- Standard edition: Agent Control and Agent CLI are now Pro-only and no longer exposed in Standard.

### v1.12.4 (2026-12-27)

- Theme & interface: smoother transition after the main background color is extracted, with unified shell, sidebar and bottom-bar surface colors; playlist popovers now scroll only inside the list while keeping bottom actions fixed.
- Accessibility & motion: reduced-motion and reduced-transparency system preferences now take effect immediately without a restart.
- Playback & lyrics: playback failures now carry their operation ID so stale errors no longer interfere; added embedded lyrics support for TXXX:LYRICS and SYLT, more reliable encoding detection for UTF-16 Chinese lyrics without BOM, and translation-only lyric files now serve as the main lyrics; untimed lyrics display as static text with a clear reason when parsing fails.
- Covers & avatars: unified the representative album cover used by Mini and refresh mounted artist avatars; improved avatar migration persistence and cache deduplication, with thumbnail invalidation clearing the in-memory cache; prefer the authoritative cover in the data folder at runtime and protect cover sync state.
- Settings: the Standard edition Settings merges Introduction into General and hides the Debug tab.

### v1.12.3 (2026-12-27)

- Startup & theme: primary color and initial cover color now sync when launching straight into Mini; the previous cover palette is shared while a track change awaits its colors, avoiding flashes back to the default color; low-performance mode no longer stacks blur on hover.
- Playback & gapless: fixed unintended auto-advance during track switches or loading, seek position mismatch before backend loading completes, and stale next-track scheduling after failed predecode; improved recovery from output-device switches and gapless scheduling failures.
- Formats & library: the Standard edition now downmixes multichannel Opus to stereo; fixed single-page Ogg Opus duration calculation, Pro WMA / TTA end-of-stream padding and embedded cover extraction; faster library scanning and cover writes.
- System media & stability: system media artwork now updates on demand and playback errors no longer show duplicate notifications; Agent Control skips startup and reports a clear message when the bundled CLI is unavailable.

### v1.12.2 (2026-12-27)

- Mini window: unified the hover hint to "double-click to return | scroll wheel to seek"; restored the transparent rounded Windows context popup; fixed cover misalignment/tearing on first hover in the native macOS Mini.
- Playback & library: improved stability for slow file loading, rapid play/pause toggling and output failures; corrected play-history durations; improved Pro format metadata/conversion compatibility, M3U path decoding and single-track refresh recovery.
- Lyrics: added 0.1-second fine offset controls, improved external translation LRC alignment and timestamp tolerance, broader embedded-lyrics scanning and clear notices for oversized lyric files.
- Theme & motion: smoother lyric/background color transitions, refined macOS native glass and liquid-glass rendering, and unified hover-scale feedback for buttons, covers and settings controls.
- Windows stability: isolated development/test builds with a dedicated data directory and single-instance lock so they can run alongside the release build, with cleanup of stale legacy processes before release startup.

For earlier releases, see [CHANGELOG.md](CHANGELOG.md).

## 🤝 Contributing

Issues and Pull Requests are welcome!

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## 📄 License

[MIT License](LICENSE)

---

*Made with ❤️ using Tauri + React*
