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

> Captured from the macOS build **v1.5.1** and kept for layout reference; some UI details may differ from the current **v1.10.2** release.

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
- 🎵 **Wide Format Support** — MP3, FLAC, WAV, OGG, AAC, M4A, ALAC, DSF/DFF/DSD and more, with built-in NCM decryption
- 🎤 **Lyrics Support** — LRC files and embedded lyrics, auto-scroll, click/drag to seek, ±5 s offset tuning, font-size − / + buttons, clickable artist / album names, and clicking anywhere in the bottom-left track info block (cover / title / artist / current lyric) opens the lyrics page
- 🌌 **Lyrics Page & Full-screen Lyrics** — the regular lyrics page shows cover and synced lyrics; the top-right fullscreen button opens full-screen lyrics over the sidebar and player bar with four switchable styles (**Style 1 Original / Style 2 Full-screen Flat / Style 3 Flat FX / Style 4 Wild Flat**); four dots at the bottom-right switch styles, and the first item in the full-screen right-click menu returns to the regular lyrics page
- 🪟 **Mini Floating Mode** — click the logo to shrink into a floating album-art card (max 800×800); hover reveals title and playback controls, three-line synced lyrics wrap instead of truncating, all four play modes match the main player, entering / leaving mini mode uses a subtle transform-and-opacity transition, and maximizing / going full-screen returns to the main window
- ▶️ **Playback Modes** — list playback, repeat-one, shuffle, and **Hot Shuffle** (weighted toward frequently played tracks: play count &gt;50 weighs 2×, &gt;200 weighs 3×, capped at 3×); hovering the Hot Shuffle button for 0.5 s explains the weighting
- 🎚️ **Playback Quality** — Gapless playback (pre-decoded next track scheduled before the end), ReplayGain (Off / Track / Album), audio output device picker, scroll-to-seek and scroll-to-volume
- ❤️ **Library Management** — Liked songs, play history (current track pinned at the top), hidden songs, play counts shown in Local Music, multi-folder and secondary-folder links, drag-and-drop import (files or folders outside the main library are linked as secondary folders automatically), incremental scanning with progress and cancel, optional adaptive folder watch, and automatic cleanup
- 💿 **Albums & Artists** — the Artists view opens first on the Albums page; grouped by album + artist, sortable by song count or name with search; open a detail page to browse tracks, locate the current song, and play the whole album or artist
- 🧑‍🎤 **Artist Avatars** — matched by normalized artist name / alias from the NetEase Cloud Music public search and cached in `<Music Folder>/.jlocal/artist_avatars/`; when no artist image is available (offline / unmatched / unknown), the card falls back to the previous album cover, then to a tonal placeholder icon; right-click an artist card or artist detail avatar → "Change artist avatar cover…" to pick one of that artist's album covers (or reset to default), persisted in the library database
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
- 🔒 **Privacy First** — library data, playlists, play counts and caches stay on your machine; no account is required. Online artist-avatar lookup only queries NetEase Cloud Music public search and caches the image locally

## 🖥️ System Track Switching & Media Controls (Windows / macOS)

JlocalMusic integrates with system-level media controls on both Windows and macOS. No extra setup is needed — playback appears in the system media panel automatically:

- **macOS (MediaPlayer)** — play / pause, previous, next, stop and seek directly from Control Center, the Lock Screen, headset controls and keyboard media keys (F7 / F8 / F9); title, artist, album, playback state, progress and the current album artwork stay in sync.
- **Windows (SMTC)** — connected to the taskbar / Lock Screen media panel and keyboard media keys through System Media Transport Controls; play / pause, previous, next and stop work directly, with title, artist, album and playback state kept in sync.
- **System feedback on track changes** — skipping from the system panel or media keys immediately reflects back into the system Now Playing view; macOS also refreshes the album artwork.

## 🎼 Supported Formats

| Format | Extensions | Status |
|--------|------------|--------|
| MP3 | .mp3 | ✅ Full Support |
| FLAC | .flac | ✅ Full Support |
| WAV | .wav | ✅ Full Support |
| DSF/DSD | .dsf, .dff, .dsd | ✅ Full Support |
| OGG Vorbis | .ogg, .oga | ✅ Full Support |
| AAC/M4A/ALAC | .aac, .m4a, .alac | ✅ Full Support |
| NCM | .ncm | ✅ Built-in decryption, metadata/cover imported |
| QMC/MFLAC/MGG | .qmc*, .mflac*, .mgg* | ⚠️ Backend `um` only, no UI entry |
| APE/WMA/WV/TTA | .ape, .wma, .wv, .tta | ❌ Not supported |

> 💡 Primarily developed and tested on macOS Apple Silicon; Windows 10/11 is also supported (custom integrated window controls, SMTC media controls, single-instance lock, NSIS installer). Linux is not supported.
> 🔒 Encrypted-format handling stays in the backend; no unlock entry is exposed in the UI. NCM requires no external tool.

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
│   │   ├── artist_avatar.rs# Online artist-avatar lookup + cache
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
npm run dev          # Frontend development
npm run typecheck    # Type checking
npm test             # Run the Vitest suite once
npm run test:watch   # Run tests in watch mode
npm run lint         # Linting
npm run format:check # Prettier check
npm run check        # typecheck + lint + format:check + tests
npm run check:rust   # Rust fmt / clippy / tests
npm run gen:types    # Regenerate TypeScript types from Rust
npm run check:all    # Frontend + workflow + Rust checks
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
- [ncm2mp3-core](https://docs.rs/ncm2mp3-core/) - NCM Decryption (Apache-2.0)
- [lofty](https://docs.rs/lofty/) - Audio Metadata (MIT)
- [sqlx](https://github.com/launchbadge/sqlx) - Database (MIT/APACHE-2.0)
- [tokio](https://tokio.rs) - Async Runtime (MIT)
- [walkdir](https://github.com/BurntSushi/walkdir) - File Traversal (Unlicense/MIT)
- [rayon](https://github.com/rayon-rs/rayon) - Parallel Iteration (MIT/Apache-2.0)
- [image](https://github.com/image-rs/image) - Image Processing (MIT/Apache-2.0)
- [tracing](https://github.com/tokio-rs/tracing) - Logging (MIT)
- [chardetng](https://docs.rs/chardetng/) - Encoding Detection (MIT/APACHE-2.0)

## 📝 Version History

### v1.10.2 (2026-12-26)
- macOS native Mini: hover and press feedback on controls, Lucide-aligned playback mode icons, native AppKit window drag and edge/corner resize, rounded queue panel with dynamic three-digit index width and a slim custom scroll indicator, plus luminance-lifted accent foreground synced to the theme primary color
- Tray / Dock "Show Interface" now restores main, lyrics, React Mini or native Mini according to the current interface mode across tray/Dock clicks, single-instance activation and external file opens, avoiding the blank main window in native Mini; main sequential-play icon aligned with the list-bullet Mini style
- Mini context menus and minimize: removed "Reveal in Finder / Explorer" from macOS and Windows Mini menus (the main-window menu keeps it); macOS now offers "Minimize", minimizing the React Mini main window or the native SwiftUI Mini panel via ABI 4 `native_mini_minimize` with a hidden fallback and restore through tray / Dock "Show Interface"
- Verification and version: frontend 180 files / 1587 tests, Rust 438 passed / 2 ignored, Swift typecheck passed; version bumped to 1.10.2 (Tauri / Cargo 1.10.2); local commit and tag only, no desktop build, not pushed

### v1.10.1 (2026-12-26)
- Package and startup cleanup: removed two unused 2000×2000 logo copies from `public/` (source originals stay in `logo/`), lazy-loaded `pinyin-pro` instead of bundling it into startup, and fixed `framer-motion` being pulled into first-screen modulepreload by `react/jsx-runtime` chunk grouping; first-screen JS dropped from about 1.24 MB (444 KB gzip) to 833 KB (261 KB gzip)
- Search: pinyin lookup now loads on demand when focusing/typing in search, opening the command palette, adding songs to playlists, or issuing Agent search commands; plain text / English matching works immediately, and pinyin results automatically refresh once the dictionary chunk loads
- Verification and version: typecheck / lint / format:check and full frontend suite (180 files / 1586 tests) passed; version bumped to 1.10.1 (Tauri / Cargo 1.10.1); local commit and tag only, no desktop build, not pushed

### v1.10.0.1 (2026-12-26)
- Lyrics style 2 highlighted line now uses the same default font as non-highlighted lines; removed ZCOOL KuaiLe `@font-face` references (source files stay in the repo, excluded from new builds), keeping Smiley Sans
- Version bumped to 1.10.0.1 (Tauri / Cargo stays 1.10.0); local commit and tag only, no build, not pushed

### v1.10.0 (2026-12-26)
- v1.10 major release: completed the Tailwind v4 visual compatibility pass after the 1.9 dependency upgrade, restoring the v3 look across lyric layouts and migrating component classes to `outline-hidden` / `backdrop-blur-xs`
- Lyrics and library data: fixed JlocalData lyric-offset sync failures and race conditions, keeping local offsets and retrying on failure; merged branch 3 (`cea4e1f` / `88230a0`)
- Verification and version: 9 completed full acceptance on `main@21e629c` (frontend 178 files / 1578 tests, Rust 430 passed / 2 ignored) and branch 3 acceptance (179 files / 1585 tests); version bumped to 1.10.0 (Tauri / Cargo 1.10.0); local commit and tag only, no build, not pushed

### v1.9.0.2 (2026-12-26)
- Fixed Tailwind v4 cascade layering by moving the global reset into `@layer base`, restoring spacing utilities that were being overridden by the unlayered `*` reset
- Added the JlocalData library data directory (`JlocalData` under the main music folder) to persist external lyrics, lyric-offset sidecars, album covers and artist avatars with scan/refresh synchronization, authoritative media lookup, and relocation support
- Version bumped to 1.9.0.2 (Tauri / Cargo stays 1.9.0); no desktop build, no Windows build, not pushed

### v1.9.0.1 (2026-12-26)
- Post-upgrade compatibility and branch integration: merged branch 1/2/5/6/7 fixes covering settings/playlist failure states, Windows glass tuning and Tailwind v4 layering, the native SwiftUI Mini player with Liquid Glass on macOS 26+, media-control errors / seek validation / cancellable encrypted prefetch, converter cache manifests and lofty 0.26 embedded-lyrics compatibility
- Version bumped to 1.9.0.1 (Tauri / Cargo stays 1.9.0); no desktop build, no Windows build, not pushed

### v1.9.0 (2026-12-26)
- Start of the 1.9 line on top of the Tauri 2.13.1 / frontend dependency upgrade baseline (React 19.3.1, Vite 8.4.6, Tailwind CSS 4.3.5, TypeScript 6.0.3, Vitest 5.1.2, ESLint 10.17.0, lofty 0.26, sqlx 0.9); the 1.9 series focuses on compatibility fixes after the upgrade
- Version bumped to 1.9.0 (Tauri / Cargo 1.9.0); no desktop build, no Windows build, not pushed

### v1.8.2.2 (2026-12-26)
- Debug logs: raised fetched system logs to 500 with millisecond timestamps, keyword search, structured fields/duration display, and a persistent history log panel
- Faster refresh: silent 3s polling while on the debug tab, immediate refresh on window focus/visibility, and a 30s cache TTL; operation logs now cover theme/background/scale/window-mode/settings/scan/playlist/queue actions with structured fields and durations, kept up to 500 entries and persisted locally
- Rust system logs now retain tracing structured fields in memory, log files and diagnostics; the default level stays info (use RUST_LOG for debug/trace)
- Version bumped to 1.8.2.2; no desktop build or Windows build performed

### v1.8.2.1 (2026-12-26)
- Removed legacy-version compatibility code: covers and avatars now use only the current cache format, library backups accept only schema v3, and old theme/UI-scale/lyric-offset/sort migrations plus obsolete compatibility exits were removed
- Core user data remains intact: likes, playlists, hidden state, play history/counts, basic settings, and the library database
- Version bumped to 1.8.2.1; macOS arm64 desktop built and installed; no Windows build performed

### v1.8.2 (2026-12-26)
- Now Playing button: the left icon switches to the animated playing bars while playing; paused and disabled states keep the locate icon, and the trailing animation bars were removed so the button size no longer changes
- Conversion cache now keys by output profile and tool fingerprint with exact expected-extension matching, preventing stale cross-format cache reuse
- New 5th theme "Mac Liquid Glass (Beta)": background material and control glass switches are independent; developer mode is a pure visibility gate with a new advanced-switch lock (default unlocked)
- Version bumped to 1.8.2; no desktop build or Windows build performed

### v1.8.1 (2026-12-26)
- Settings → Debug: merged Logs and Operation Log into a unified Logs & Diagnostics panel with a single timeline, source/level filters and error highlighting; clearing now also truncates persisted log files; operation logs are structured with unified copy/export
- Library refresh now invalidates cover and color caches per path, prevents stale in-flight results from overwriting, and preserves unaffected covers and colors across refresh, delete, and path relocation
- Version bumped to 1.8.1; no desktop build or Windows build performed

### v1.8.0.8 (2026-12-26)
- Settings → Agent page heading now displays "Agent control (Beta)"; the settings tab label stays "Agent"
- Guide tab and song-management prompts updated for the current 1.8 UI, including the report-first-confirm repair workflow and the 1.8.0.8 feature list
- Version bumped to 1.8.0.8; no desktop build or Windows build performed

### v1.8.0.7 (2026-12-26)
- Settings → Agent restored: copy the Skill with the full bundled jlocal-cli path, toggle local Agent control, inspect CLI path / PATH status and preview the Skill
- Agent UI bridge and Rust control service restored: views, lyrics, full-screen lyric styles 1–4, mini mode, mini lyrics and now-playing list, sidebar, queue and locate-current controls; jlocal-cli builds and ships inside the app and registers in PATH on launch
- Skill, Guide "AI control" card and English translations updated for the current 1.8 UI; two unused helpers removed to keep strict Clippy clean
- Version bumped to 1.8.0.7; Mac arm64 app built and delivered; Windows build deferred

### v1.8.0.6 (2026-12-26)
- Bottom-right toasts: Sonner base styles bundled into the app CSS, fixing missing padding, row bleed-through and low stacking order; pinned above the volume bar with a clearer border
- macOS: left click on the menu-bar icon shows the main window directly; right click keeps the original menu
- Windows mini: 12px gap between album card and queue panel, frosted queue panel and translucent scrollbar (kept, not built)
- Version bumped to 1.8.0.6; Mac arm64 app built and delivered; Windows build deferred

### v1.8.0.5 (2026-12-26)
- Pointer hint bubble made thicker (px-4 py-2, 12px text, 12px radius)
- Version bumped to 1.8.0.5; Mac arm64 app delivered to Desktop; Windows build deferred

### v1.8.0.4 (2026-12-26)
- Playback: smaller inner icon scaling on hover/click while keeping centered bounce
- Song list: throttled ~32ms cover batch prefetch during scrolling, ~8-row lookahead; fast size-aware batch path with progressive per-row fallback
- Version bumped to 1.8.0.4; Mac arm64 app delivered to Desktop; Windows build deferred

### v1.8.0.3 (2026-12-26)
- Playback feedback: inner play/pause icon centers and enlarges without tilt; outer circle and Play All pill scale with click bounce
- Covers: size-aware batch cover prefetch for album/artist grid windows; pipelined artist avatar prefetch prioritizing visible artists
- Toast stays fixed bottom-right above the player bar; Lyrics style 1 fast switching optimized without slow Canvas filters or heavy backdrop repaints
- Version bumped to 1.8.0.3; Mac arm64 app delivered to Desktop; Windows installer archived and installed

### v1.8.0.2 (2026-12-25)
- Windows: toast notifications restored to bottom-right above the player bar; Liked / Playlist headers aligned and tuned; left-click tray icon shows the main window
- Performance: JPEG/PNG cover cache self-healing, visible-first cover queue with debounced prefetch, background artist-avatar prefetch, faster thumbnails, throttled theme-color sampling, pre-baked blurred background for Lyrics style 1
- Playback feel: Play / Play All feedback moved to the inner play/pause icon (hover enlarge + click bounce); fixed macOS false low-performance detection that removed play feedback and Now Playing elastic scroll
- Also includes accepted 9号 tasks: external translation files / multi-line lyrics with offset migration on relocation; event-driven playback progress and stale-play cancellation; converter traversal depth and component-level Windows sensitive-folder blocking
- Version bumped to 1.8.0.2 (Tauri / Cargo semver stays 1.8.0); local commit and tag only, no push; Mac arm64 build delivered to Desktop

### v1.8.0.1 (2026-12-25)
- Lyrics state reset on refresh/switch and old-lyric isolation; low-performance motion fallback; corrupt cover and avatar cache epoch stability; queue regression tests
- First-frame startup shell and parallel timing, single IPC for empty hidden list, playlist lazy-load gate; folder-watch baseline and Windows cleanup fixes; Rust player/converter module splits
- Version bumped to 1.8.0.1 (Tauri / Cargo semver stays 1.8.0); local commit and tag only, no push and no build

### v1.8.0 (2026-12-25)
- Windows top-bar alignment, progress-bar drag ghost-jump fix, Settings cache reuse and queue entry identity reconciliation
- Lyrics reset on switch/refresh; automatic folder watching moved to a 30-minute baseline with adaptive slowdown on external/network drives
- Secondary-folder hierarchy model, album cover batch fallback and Rust playback boundary fixes (SMTC audit / ReplayGain / seek / lock-free reads)
- Local commit and tag only; no push and no build; follow-up patch versions use 1.8.0.1
- Post-tag fixes on main (still 1.8.0): progress-bar release click guard and Play All disabled-state styling; system media-control update deduplication, failure logging and command error feedback

### v1.7.9.1 (2026-12-25)

- Interface, theme, startup and cache checkpoint: smoother list scrolling and progress-bar dragging; steadier hover hints and unified elastic locate scrolling; play/cover hover feedback with reduced-motion support; macOS native material background sync with settings toggle and fallback; startup restore prioritizes current-song and queue data with parallel play-count loading; unified write-outcome diagnostics and resync; cover-cache eviction protects newly scanned covers; artist avatars gain validation, atomic writes and epoch guards
- Only the version number is bumped to 1.7.9.1 (Tauri / Cargo semver stays 1.7.9); no build or installer is produced in this checkpoint

### v1.7.9 (2026-12-25)

- Interaction, accessibility & motion checkpoint: global hotkeys pause while overlays/settings are open; unified modal focus trap and focus restore; lyrics toggle and theme picker details fixed; non-default UI scale startup no longer flashes; smooth theme-color transition and CSS-variable based instant preview; rAF-batched hue slider; blurred background crossfade; single root background tone source
- Data, cache & engineering: read/write IPC timeout split, playlist reorder rollback guard, storage write failure feedback, startup warm-up scheduling; thumbnail LRU and validated atomic writes, empty-library orphan cleanup, legacy cover migration, adaptive cover-cache budget with reference protection, unified artist avatar cache; unified test mocks, type-generation cache, scan benchmark, and CI/Rust check alignment

### v1.7.8 (2026-12-25)

- Correctness and consistency checkpoint: unique queue identity, gapless-prep reset on queue changes, playback race guards, like/hide state resync, atomic conversion with temp-file validation, relocation migrating playlist/artist covers, and cover-cache budget/eviction with in-flight request cleanup; no new features, library data and playback behavior remain compatible

### v1.7.6 (2026-12-25)

- Structure and consistency checkpoint: single driver for theme-color transitions and global CSS variables; unified size-based cover command with shared decoding, color extraction and pre-blur; shared menu/popover shell and anchor positioning; App.tsx lifecycle, navigation, pre-warming and hotkeys split into dedicated hooks; lyrics page and four immersive layouts share playback controls, cover, progress bar and action buttons; unified hover-hint timing and shared action/filter entries; no new features, library data and playback behavior remain compatible

### v1.7.4 (2026-12-25)

- Structure checkpoint: split queue, playlist, and mini-window geometry modules, introduced lyrics-wheel frame batching, and added developer-mode effect diagnostics toggles; temporarily disabled the Settings Agent tab and jlocal-cli build, with Agent work deferred until after 1.8 / major-version transitions

### v1.7.3.8 (2026-12-25)

- Further platform decoupling: split mini context menu into Windows and native modules, extracted titlebar drag/double-click platform strategies, and moved macOS focus-hover and Windows popup lifecycle into dedicated hooks with no UI or behavior changes

### v1.7.3.7 (2026-12-25)

- Split platform-specific window controls into separate macOS and Windows components behind a shared dispatcher, reducing cross-platform coupling with no UI or behavior changes

### v1.7.3.6 (2026-12-25)

- Low-risk internal refactor: extracted mini-window geometry and persistence helpers into a dedicated utility module, and moved SongList presentational parts and shared styles into their own files with no UI or behavior changes

### v1.7.3.5 (2026-12-25)

- Continued internal structure work: split playback options, system integration / folder watching, and data protection logic from the Settings general hook into dedicated domain hooks, with no UI or behavior changes

### v1.7.3.4 (2026-12-25)

- Refined the Settings page structure by splitting the music folder / library prompt, library maintenance, and About / updates / data protection / version history cards into dedicated components with no UI or behavior changes

### v1.7.3.3 (2026-12-25)

- Continued internal structure work: extracted Settings general-tab and lyrics immersive-mode state logic into hooks, further simplifying both page entry files with no UI or behavior changes

### v1.7.3.2 (2026-12-25)

- Continued internal structure work: split the Settings general tab and the lyrics scroll/render pane into dedicated components while keeping the UI, playback behavior, and library data unchanged

### v1.7.3.1 (2026-12-25)

- Internal structure optimization: split the global stylesheet, pure play-queue logic, and large Settings, Lyrics, Albums, Playlists, and mini player views while keeping the UI, playback behavior, and library data unchanged

### v1.7.3 (2026-12-25)

- Split the Rust database layer into domain modules (songs, play history, cleanup, hidden songs, playlists, settings) with no changes to the database schema, SQL queries, or existing library data

### v1.7.2.3 (2026-12-24)

- Albums, artists, and playlists left-rail covers now stay sharp while scrolling and magnifying, with a dedicated 256px thumbnail tier and device-pixel-aligned 2D layout
- macOS CI now builds a universal dmg for both Apple Silicon and Intel Macs

### v1.6.1 (2026-12-23)

- Fixed the mini full title/artist tooltip not reappearing after the track changes while the pointer stays on the title area
- Reordered the mini context menu: Show Lyrics on top, Back to Main View at the bottom, two items above the divider (lyrics, playlist) and three below (Add to Playlist, Reveal in Finder, Back to Main View; Minimize kept on Windows)
- Removed the lyrics icon from the mini hover header; lyrics are toggled from the context menu only

### v1.6.0 (2026-12-23)

- Mini player lyrics use no frosted panel: a deeper bottom fade plus layered text shadows keep white lyrics readable over bright covers; the top title/artist area is unchanged
- Added `docs/PERFORMANCE_REVIEW_1.6.md` with prioritized performance optimization items for follow-up 1.6 releases (theme logo recoloring, fullscreen blur, cover color extraction, etc.)
- Windows adaptation and metadata versions reviewed and synchronized; packed 1.6.0 for macOS and Windows

### v1.5.3.4 (2026-12-23)

- Small controls get larger invisible hit areas without changing their visible size: song row checkbox/actions, queue, search clear, theme swatches, UI scale, switches, lyrics font size/offset, and mini player controls
- macOS Dock context menu no longer duplicates Hide — the custom item is removed while Show Main Window, Minimize, and Now Playing controls remain
- Blur 2 theme is darker and blurrier (112px blur, 1.8× scale, deeper overlays)

### v1.5.3.3 (2026-12-23)

- Accent and adaptive colors now protect white text/icons: overly bright colors are automatically darkened while keeping hue and saturation; the 3-level brightness control is removed
- Theme 3 orange is now `#fc554c`; theme 4 is now Teal `#3bb2bf`; Free Color keeps live hex readout
- Fixed the main UI flashing when switching immersive lyrics styles; style 4 font controls use square press targets without the bright frame; Reset aligns with Normal
- macOS tray and Dock menus add Hide plus a separated Now Playing row (title + play / previous / next); Windows tray adds Hide and the same controls
- Bottom bar returns to 76px with 48px cover; controls shift slightly lower; sidebar J matches local at 15px with the 108px pill unchanged
- Liquid glass restyled toward Apple HIG with unified panel contrast and legibility

### v1.5.3.2 (2026-12-23)

- Hidden-song context menu now only offers Restore; hidden songs are auto-restored when added to a playlist or liked
- Sidebar defaults to collapsed on first launch; bottom bar grows to 88px with a 56px album cover and more vertical spacing
- macOS Now Playing loads 512px artwork in parallel and falls back to a larger centered app logo (slightly smaller than full size) instead of the tiny system icon
- Lyrics style 4 drops its outer frame and enlarges the album cover; style 3 album corners now match the main player bar (12px)
- Theme color adds a 6th Free Color option with a full-spectrum picker, hue slider, and live hex readout

### v1.5.3.1 (2026-12-23)

- v1.5.3.1: macOS Dock menu replaces system Hide with Minimize below Show Main Window; tray menu adds Minimize as the second item

### v1.5.2.10 (2026-12-23)

- Lyrics context menu narrowed to 208px; offset buttons keep only arrows and 0.5s, with consistent reset/value alignment in normal and full-screen menus
- Sidebar wordmark renamed to Jlocal with symmetric 20px insets on the hover pill; macOS Dock menu adds Show Main Window and restores minimized windows
- Settings Guide and README add a dedicated Windows / macOS system media controls section; Agent moved to the v1.6 roadmap

### v1.5.2.9 (2026-12-23)

- Narrowed the lyrics context menu and strengthened hover / press feedback on Style 1 / 2 / 3 playback controls
- Virtualized the Albums / Artists / Playlists grids and scheduled cover / avatar loads by visible rows with limited decode concurrency
- Fast song-list scrolling now batches visible-row thumbnail prefetch; low-performance laptops automatically reduce background blur and glass cost
- Added 3 accent brightness levels in Theme settings (level 3 default, levels 1–2 darker), affecting accent controls only

### v1.5.2.8 (2026-12-23)

- Mini player controls now share the same Tooltip behavior (bottom controls above, top buttons below) with native `title` hints removed
- Style 2 progress thumb gained a glass highlight and accent glow on hover; normal lyrics fullscreen button is inset evenly from the top and right; lyrics style 1–4 menu buttons are small circles
- Mini controls sit lower when lyrics are shown; sidebar collapsing text now fades smoothly via opacity / transform

### v1.5.2.7 (2026-12-23)

- Restored the hairline under the collapsed traffic-light zone so it meets the sidebar divider
- Settings tab label is plain Agent again; only the Agent page heading shows In development

### v1.5.2.6 (2026-12-23)

- Blur 2 now matches the previous Blur 1 darkness, and Blur 1 is darkened further; removed the description copy under Gradient / Blur / Liquid Glass in Theme settings
- On macOS collapsed sidebar, the traffic-light area shares the same background as the title bar instead of a separate block; bottom-left song info shifted right for cleaner spacing
- Agent settings tab and page are marked In development (EN: In development)
- Added text shadows to the Play All button and now playing list text for better readability

### v1.5.2.5 (2026-12-23)

- Foregrounds on theme-filled buttons, badges, and active states are now always white instead of switching to dark on bright accents
- Blue theme and the custom blue swatch now use `#00ACFF`, matching the Logo blue after Display P3 → sRGB color management

### v1.5.2.4 (2026-12-23)

- Lyrics style 2 Chinese lyrics now use the bundled rounded ZCOOL KuaiLe font while English and digits stay on SF Pro Rounded
- Registered a CJK-only `JLocal Rounded CJK` font face and allowed weight synthesis so the 400-weight Chinese face matches the 600-weight English look

### v1.5.2.3 (2026-12-23)

- Lyrics style 4 play/pause button now shows only a larger white icon (no outer color block); stronger hover, press, and toggle feedback
- Lyrics styles 3 and 4 shrink the lyrics stage to 80% with a smooth transition when paused

### v1.5.2.2 (2026-12-23)

- Restored tooltip corner radius and padding after the v1.5.2.1 width fix accidentally dropped them
- Lyrics context menu now marks “In development” on the section heading; the four style buttons show only 1 2 3 4

### v1.5.2.1 (2026-12-23)

- English mode now uses an aligned English pool for blank-area right-click hints; updated the stale lyric style switcher hint
- Global tooltips size to max-content with a max width, fixing vertical character stacking near screen edges
- Mini mode: shifted the macOS title area right to clear the traffic lights; hovering a truncated title or artist shows the full name
- Lyrics style 3: moved the current lyric anchor down another 5% (42% → 47%)

### v1.5.2 (2026-12-23)

- Lyrics styles 1–4 are now labeled “In development” in the context menu; removed the persistent bottom-right style switcher so styles switch only from the lyrics context menu
- Lyrics 4: removed the sharp top-right triangle decoration and moved the current lyric down by about 5%

### v1.5.1.2 (2026-12-23)

- Added Developer mode in Settings → Debug (off by default); Flat 1 / Flat 2 themes are hidden when off and fall back to Blur 1 if active
- Moved “Follow Album” to the first accent option (default for new users) and moved the Logo accent-follow switch into the Accent color card
- Replaced near-black foregrounds on bright themed surfaces with the dark surface token for better color integration across the UI
- Swapped lyrics styles 2 and 3 positions (and synced Agent `lyrics style` numbering); made the bottom-left cover in lyrics style 3 circular
- Mini mode: hovering shows title / artist first and appends “Double-click to return” after a short dwell; added English strings for new settings and hint

### v1.5.1.1 (2026-12-23)

- 9 UI scale steps (0.7×–1.3×) with legacy 5-step state migration
- Lyrics 4: center light block removed, larger background motion; Lyrics 3: livelier top-right droplets, smaller style switch; Lyrics 1 / 3 progress glass blended with theme accent
- Compact lyrics context menu with single-row offset controls; mini progress line dims by default and brightens on hover
- Mini context menu: playlist toggle first, back to main second with separator, Add to Playlist submenu (incl. New playlist…)
- Tooltip viewport clamping fix and remaining English-mode translations across Settings, menus, toasts and dialogs

### v1.5.1 (2026-12-23)

- Added full Chinese / English UI switching (Settings → General → Language)
- Fixed lyrics styles 1–4 clipping, stacking, sheen block and transitions; hidden-page empty column and same-album cover fallback (including NULL-cover decoding fix); mini lyric contrast and progress capsule
- Rebuilt six-theme previews, brightened Blur 1, strengthened theme-colored Liquid Glass, and switched the play-queue current row to equalizer bars
- Re-captured all README screenshots for v1.5.1

### v1.5.0.5 (2026-12-23)

- 修复「试一下右键」提示卡住；边栏收起 Logo / 顶部边线平滑动画
- macOS 系统正在播放显示专辑封面
- 歌词切换按钮去数字、样式 4 去竖条、液态玻璃回归主题色、歌词 1/3 播放键更饱和
- 修复右键「加入歌单」浮层远离鼠标（歌曲 / 专辑 / 歌手 / mini）

### v1.5.0.4 (2026-12-23)

- 歌词样式 3：取消字号过渡与二次校准，切歌词不再大幅上下移动
- 歌词样式 4：背景固定持续，不再随歌词切换
- 全屏歌词样式切换：改为 36px 数字圆按钮 1–4，四种界面更易点击

### v1.5.0.3 (2026-12-23)
- 💎 **Liquid-glass logo** — Removes the backdrop blur that softened the logo itself; keeps edge highlights, inner rim and glass-shell shadow so the logo stays crisp

### v1.5.0.2 (2026-12-23)
> ✍️ Style 4 true single-layer white and simplified, larger shapes + 🎤 Style 3 system rounded font and softer transitions + 🎨 Plane 2 top-right compressed + 🌫️ Blur 1 / Blur 2 renamed left-to-right + 💎 Glass logo no longer washes out the logo + 🖱️ "Try right-click" only on blank areas with fun hints
- ✍️ **Lyrics style 4** — Disables synthetic 900 bold on 400-only bundled fonts and forces a single pure-white layer with no stroke/shadow; locks Smiley Sans, removes tiny ornaments, enlarges the stamp, bars and two main geometric shapes
- 🎤 **Lyrics style 3** — Switches to system rounded fonts (SF Pro Rounded / PingFang SC 600); song swap now fades out 200 ms, swaps at 180 ms and fades in 480 ms, with 0.5 s-scale transitions for font size, opacity and lyric scrolling
- 🎨 **Theme settings** — Plane 2 lightening halved with a top-right darkening shade; blur tiers renamed left-to-right as Blur 1 (deeper) / Blur 2 (brighter) with shorter current-state descriptions; glass logo uses low-opacity highlights and light blur
- 🖱️ **Try right-click hint** — Now appears only on blank areas that actually show the fun right-click toast, not on regions with their own context menus

### v1.5.0 (2026-12-23)
> 🎨 All six themes now style dialogs, search, Now Playing and context menus + 🌫️ Blur 2 / Blur 1 reordered dark-to-light + 📐 Sidebar finalized to match the Settings button width and alignment
- 🎨 **Six-theme UI coverage** — theme and glass state is synced to the root element; dialogs, command palette, search inputs and recent-search menu, Now Playing button, play queue, context menus, add-to-playlist popover, play-all menu, lyrics font menu and mini queue now inherit the active plane / gradient / blur surface variables with frosted glass on theme modes
- 🌫️ **Blur order** — Blur 2 (darker) now sits on the left and Blur 1 (lighter) on the right, matching the dark-to-light order of Plane and Gradient rows
- 📐 **Sidebar alignment** — expanded sidebar is 148 px; every nav item plus the bottom Collapse / Settings buttons is 108×48 px with 20 px left and right margins; Logo left edge stays at 20 px and the JLocal / nav text starts align at 76 px

### v1.4.2 (2026-12-22)
> 🎨 Theme settings reduced to 6 UI themes + independent liquid-glass switch + 🎤 style 3 calmer colors, brighter dots, no end dot, fast song cut + ✍️ style 4 spacing, top-left label, tighter offset layers + 🖱️ simplified mini context menu
- 🎨 **Theme settings (6 themes)** — Plane 1 / Plane 2 (brighter), Gradient 1 / Gradient 2 (first two kept), Blur 1 (old Cover 1) / Blur 2 (old Cover 4); fresh installs default to Blur 2; legacy saved modes migrate automatically
- 💎 **Independent glass toggle** — liquid-glass surfaces and buttons are now controlled by a separate switch instead of being tied to gradient themes
- 🎤 **Lyrics style 3** — further lowers scene accent / palette saturation, brightens the bottom-right style dots, removes the white progress end dot, and cuts song changes with a 70 ms swap + 150 ms fade-in
- ✍️ **Lyrics style 4** — more space between the current line and following lines, a NOW SINGING / track label at the top-left, tighter theme-color and near-black offset layers with a single white main glyph, and narrower per-character scale jitter
- 🖱️ **Mini context menu** — simplified to Back to Main, Add to Playlist, Hide (Restore when hidden), Now Playing (opens the queue), and Reveal in Finder; Windows keeps Minimize

### v1.4.1 (2026-12-22)
> 🪟 Sidebar logo + nav icon center aligned + ▶️ white play glyphs + 🎤 style 3 smoother song switch + 🎨 style 4 cleaner offset layers + 🌌 3 gradients + 4 covers with migration + 💎 brighter gradient theme buttons + 🍎 macOS fullscreen double-click exit
- 🪟 **Centered sidebar icons** — expanded nav icon centers now match the 48 px logo center (44 px) while text starts stay aligned
- ▶️ **White play glyph** — main player bar and all full-screen lyric play buttons use a white triangle
- 🎤 **Style 3 switch performance** — removed full-screen blurred cover, heavy caustics/ribbons and backdrop filters during song swaps; added static glow layers
- 🎨 **Style 4 layered text** — white glyph + saturated theme-colored offset + near-black tinted offset, no third blurry shadow
- 🌌 **Background levels** — gradients now 3 levels (new darkest level + original 1 + original 3), covers 4 levels (two brighter variants of original 4/5 + original 4/5), old saved levels migrate automatically
- 💎 **Gradient theme buttons** — primary buttons and active nav items are lightened to match default-mode brightness
- 🍎 **macOS fullscreen exit** — added `core:window:allow-set-fullscreen` so double-clicking the top bar exits system fullscreen
### v1.4.0 (2026-12-22)
> 🌌 Background settings expanded to 11 levels with a darker gradient 1 + global gray-text readability + 🎤 lyrics style 3/4 refinements + smooth full-screen song-switch fade + 🪟 sidebar icon/logo alignment
- 🌌 **Background settings (11 levels)** — 5 album-color gradients plus 5 enlarged blurred covers; gradient 1 is now much darker, the brightest level remains slightly darker than the old gradient 2, and blurred cover 1 is noticeably blurrier; without an album cover the background falls back to theme 1 logo blue
- 🔤 **Global gray-text readability & theme colors** — gray secondary text is globally brightened in normal mode and brightened further by background brightness in theme modes; blue theme matches the logo blue, neon green is slightly darkened, and solid theme-color buttons stay at full brightness in gradient modes
- 🪟 **Sidebar alignment** — expanded sidebar icons align with the logo left edge while nav text stays aligned with the JLocal wordmark on macOS / Windows; Windows expanded navigation starts lower to leave breathing room under the logo
- 🎤 **Lyrics style 4** — removed fine stripes/dots and the blurry top-right blob; added crisp triangle and bar shapes; the current line wraps into 1–3 lines with white glyphs over colored offset layers for clearer strokes; white play/pause icon; borderless dock and larger play button
- 🎤 **Lyrics style 3 & spacing** — more following lines below the current line; brighter progress-bar time labels and white end dot; exit button and bottom-right style dots keep 16 px clearance from panel corners
- 🎤 **Full-screen lyrics transition** — song switches now fade old lyrics out, swap after a short delay, and fade new lyrics in slowly; lyric scrolling uses a slower non-bouncy curve
### v1.3.5 (2026-12-22)
> 🗣️ Clear “lyrics page” vs “full-screen lyrics” naming in Agent Skill / CLI + 🎨 fixed oversaturated style 3 lyrics + 🪟 whole-window background theme with top-left→bottom-right diagonal gradients and light liquid glass
- 🗣️ **Lyrics naming boundary** — the normal lyrics page is now called “歌词界面”; the full-window immersive layer with styles 1–4 is “全屏歌词界面”; Agent Skill and CLI help/state wording follow the same distinction
- 🎨 **Style 3 saturation fix** — accent colors are clamped by HSL saturation and mixed toward white; fixed a 0–100 vs 0–1 HSL saturation check that made the guard almost always true
- 🪟 **Whole-window background theme** — background settings now apply to the main views, sidebar, player bar and lyrics page together; the 3 gradient levels run diagonally from a dark top-left (32% / 20% / 8% stops) into the album color at the bottom-right
- 🧊 **Light liquid glass** — gradient levels give settings cards, search fields, Play All button, active sidebar item, player bar and normal lyrics controls translucent surfaces with soft highlights
### v1.3.4 (2026-12-22)
> 💬 Blank-area hint pool expanded to 60 + 🎤 lyric offset now vertical (earlier on top, later below) and remembered per song + 🪟 mini now-playing list moved outside below the cover + 🖱️ hover “try right-click” hint + ▶️ Play All on Local Music + 🌌 7 main-background modes + 🤖 concise Agent Skill replies
- 💬 **Blank-area hint pool** — added the newly confirmed playful/usage hints (including “我可是win mac双休选手！”), 60 in total; still replaces in place at random and stays ~2.3 s
- 🎤 **Lyric offset controls** — immersive right-click offset panel is now vertical: Earlier / Reset / Later with Earlier on top; offsets are stored per song so other tracks remain unaffected
- 🪟 **Mini now-playing list outside the frame** — the queue panel now sits below the square album frame; the window grows downward when opened and shifts up near the bottom edge, while closing keeps it square
- 🖱️ **Try right-click hint** — hovering areas with context menus (songs, sidebar, album/playlist cards, player bar, queue, lyrics pane, mini frame) shows “试一下右键” beside the cursor
- ▶️ **Play All on Local Music** — the header now has a Play All button, random starting point by default with an option to start from the beginning
- 🌌 **Background settings (7 modes)** — Settings → General adds Default, 3 album-color gradient levels, and 3 enlarged blurred-cover levels for side-by-side comparison
- 🤖 **Agent Skill concise replies** — the copied Skill now instructs agents to report only user-visible outcomes, without echoing booleans / JSON / state snapshots
### v1.3.3 (2026-12-22)
> 🪟 Sidebar logo alignment + 🗣️ English-mode placeholder + 💿 collaboration-aware album filters + 🎤 bottom-right style dots, focused style 3 and new wild style 4
- 🪟 **Windows sidebar logo spacing** — expanded logo now has 20px top/left padding, collapsed logo 14px top/left, matching the rounded top-left corner
- 🗣️ **English mode placeholder** — Settings → General now shows a disabled “English / Coming soon” button; hovering nearby for ~0.9 s shows “这么装 你也要学English？”
- 💿 **Collaboration-aware album filtering** — album search and artist album filters now include every participating artist; tracks missing `album_artist` still merge into the album when their artist contains a uniquely matching explicit album artist; same-name albums by different artists stay separate
- 🎤 **Lyrics controls & interaction** — style dots moved to a fixed vertical strip at the bottom-right across all four styles; the first item in the immersive right-click menu is “返回常规界面”
- 🎨 **Style 3 expansion** — removed the bottom hint bar, widened the lyrics stage, and limited context to one line before and after the current line at a much smaller size so lyrics no longer spill below the frame
- 🤘 **New style 4 “Wild Flat”** — a more aggressive flat-poster variant of style 2 with an extra-large current line, steeper rotation, fewer and smaller context lines, a `76×76` play button, and animated diagonal color slabs; Agent / CLI lyric style numbers now accept 1–4
### v1.3.2 (2026-12-22)
> 🎤 Fixed-position style switcher across all three lyric styles + 🎨 flat style 2 controls & single-line progress + 🎲 random blank-area context hints
- 🎤 **Unified top-right controls across lyric styles** — the 1 / 2 / 3 style dots and Exit button now share the same fixed top-right position and size in all three immersive lyric styles, so they no longer jump around when switching
- 🎨 **Flat style 2 refinement** — removed the top info bar and bottom hint bar to give lyrics the full stage; enlarged the bottom control cluster, flattened the album cover and play/pause button, and reduced the progress bar to a single thin line
- 📝 **More initial lyric lines in style 2** — before playback reaches the first timestamp, style 2 now shows up to 12 lines instead of 5, centered vertically
- 🎲 **Random blank-area right-click hints** — the hint now starts with “JlocalMusic 就想简单听个歌怎么了？” and expands into a 39-entry pool of playful tips; each right-click replaces the hint in the same spot, staying about 0.5s longer
- 🪟 **macOS fullscreen hint wording** — the top-bar tooltip now reads “双击退出全屏”; double-clicking exits fullscreen just like Esc
### v1.3.1 (2026-12-22)
> 🪟 Mini remembers its own position, size, lyrics and now-playing list + native context menu + now-playing drawer; 🎤 immersive lyrics polish; 🪟 Windows header lifted with square window controls; 🖱️ playlist / artist / album context actions
- 🪟 **Mini mode memory decoupled from the main window** — remembers its own size, position, lyrics toggle and now-playing list toggle; exiting restores the main window's original position before resizing so it no longer gets pushed left when mini was docked on the right
- 🪟 **Native mini context menu & now-playing drawer** — right-click opens a system menu at the cursor that can extend beyond the mini window; a translucent now-playing list sits at the bottom of the album cover and switches tracks on click
- 🎤 **Immersive lyrics polish** — style 1 drops the decorative top/bottom bars and the left accent bar, expands the lyrics area and gives the vinyl a non-linear slide-out animation on pause; style 2 gains a subtle animated ambient background; style 3 removes the top bar that collided with macOS window buttons
- 🖥️ **Windows header lifted** — the main header is shorter and shifted up, and the custom minimize / maximize / close buttons are now square and lifted to align with the search bar
- 🖱️ **Playlist / artist / album context menus** — Play All and Add to Queue for all three; artists and albums also offer Add to Playlist and Hide All Songs using the per-song hide logic (restorable one by one)
### v1.3.0 (2026-12-22)
> 🎨 No placeholder flash during cover transitions + 🪟 mini max size lowered to 800×800
- 🎨 **Smooth cover transitions without the “no album art” placeholder** — the mini player and the bottom-left player-bar cover keep showing the previous cover until the next song's cover loads, then crossfade to it; the placeholder only appears once the new song is confirmed to have no cover
- 🪟 **Mini mode max size 800×800** — the window limit is lowered from 1000×1000 to 800×800 across drag resizing, system max-size clamping, saved window size and the Settings guide
### v1.2.5 (2026-12-22)
> 💿 Album grouping fix + ☑️ two-row batch toolbar & complete multi-select menu + ↕️ Local / Liked scroll-to-top
- 💿 **Album grouping fixed on macOS** — albums now group by album artist (ALBUMARTIST / TPE2 / aART) with fallback to the track artist, and merge version suffixes / punctuation variants, so collaborations no longer split into standalone albums
- ↕️ **Local / Liked no longer jump to the current song** — clicking those sidebar items returns to the top of the list instead of locating and locking onto the playing track
- ☑️ **Two-row batch toolbar** — batch actions align with the header icon columns: Add to Queue / Playlist, Like / Unlike, Hide / Restore
- 🖱️ **Complete multi-select context menu** — separate Like / Unlike / Hide / Restore actions (with an “N songs” suffix) for selected tracks
### v1.2.4 (2026-12-22)
> 🖱️ Player bar context menu + ⚙️ Settings cleanup + 🖥️ crisp Windows 2K bold text
- 🖱️ **Player bar context menu** — right-clicking the bottom-left cover / track info now opens the same song menu used in lists (Add to Playlist, Like / Unlike, Hide / Unhide, etc.) instead of the system “Save image as / Copy image” menu
- ⚙️ **Settings cleanup** — removed the top-right close X and reordered tabs to General / Agent / Guide / Logs / Debug
- 🖥️ **Crisp Windows 2K bold text** — small bold Chinese labels such as Play All, the active sidebar item and the player-bar title now use a lighter weight suited to small sizes instead of Microsoft YaHei's overly heavy Bold fallback
### v1.2.3 (2026-12-22)
> 🏷️ Compact filter chip + 🎤 multi-artist parsing fix + 🪟 Windows mini title bar & context menu + 📖 slimmer guide
- 🏷️ **Compact artist filter chip** — the “歌手：xxx” chip now uses a 26px height, 11px text and a 20px clear button, with tighter vertical padding in the filter row so the scroll clipping line sits higher while keeping breathing room from the header and edges
- 🎤 **Multi-artist parsing fixed** — slash-separated collaborators now split even without spaces or with full-width slashes (e.g. `Taylor Swift/Bon Iver`, `薛之谦/刘惜君`, `Charlie Puth/Selena Gomez/Mr. Collipark`), while slash-bearing acronym band names such as `AC/DC` stay intact
- 🪟 **Windows native title bar removed & lyrics close X removed** — the Windows window chrome is now integrated into the UI with custom Minimize / Maximize / Close buttons at the top-right and safe spacing in view headers; the normal lyrics page drops the confusing “关闭歌词” X and keeps only the fullscreen entry (switch views from the sidebar or press Esc to leave); mini mode shows only the album cover, replaces the WebView menu with song actions (Add to Playlist, Like / Unlike, Hide / Unhide, etc.), and puts Minimize in that same menu
- 📖 **Guide updated** — trimmed the basic usage and feature notes and added an AI control overview with its permission boundary
### v1.2.2 (2026-12-22)
> 🎤 Artist album shortcut + 🏷️ version bump
- 🎤 **Clickable artist album count** — the “N albums” pill on an artist page now opens the Albums view pre-filtered to that artist’s albums (including collaborations), with a removable “歌手：xxx” filter chip
- 🪟 **Windows install icon cache refresh improved** — the NSIS hook now also refreshes the install directory and Start Menu folder so `jlocal.exe` in Explorer no longer falls back to a blank file icon
### v1.2.1 (2026-12-21)
> 🚫 UI song drag removed + 🪟 rounded Windows app icons
- 🚫 **Song drag removed from the UI** — removed row dragging in song lists, dropping songs onto sidebar playlists / queue buttons, the player-bar queue drop target, and queue drop zones / drag-to-reorder handles; right-click menus and Add to Playlist / Queue buttons remain, as do queue remove / clear / keep-current actions; window dragging and external audio file drop import are unchanged
- 🪟 **Windows app icon corners** — all icon PNGs, every `icon.iconset` image, `icon.icns` and all 7 `icon.ico` frames now share clean ~20% rounded transparent corners so Windows window / taskbar / installer icons no longer render square
- 🧹 **Stale desktop shortcut icon fixed** — Windows caches exe icons by path, so manual desktop shortcuts could keep an old square icon after upgrading; an NSIS post-install hook (`src-tauri/nsis-hooks.nsh`) now calls `SHChangeNotify` for `jlocal.exe`, `jlocal-cli.exe` and shortcuts to refresh Explorer's icon cache automatically
- 🔗 **`jlocal-cli` registered on PATH automatically** — on startup the app links the bundled CLI into `$HOME/.local/bin` (macOS / Linux, with shell PATH setup) or appends its install directory to the user PATH (Windows); new read-only `get_agent_cli_info` exposes path and registration status in Settings → Agent
- 🧭 **Agent Skill embeds the full CLI path** — the generated Skill now starts with the absolute `jlocal-cli` path and rewrites every command example to that full path (quoted when needed), so the first call works without searching for the binary or reading source
- 🖥️ **Crisp Windows 2K typography** — entrance animations now release their compositor layer after finishing instead of retaining `will-change` / `translateZ(0)`, restoring WebView2 ClearType subpixel antialiasing; Windows text also enables `optimizeLegibility` and kerning for sharper mixed Chinese / Latin text at 125% scaling

### v1.2.0 (2026-12-21)
> 🤖 Agent auto-launch + 🧭 full interface navigation whitelist + 🎛️ main-UI actions + ⚙️ Settings version info
- 🚀 **Agent can launch the app** — when JlocalMusic is not running, whitelisted commands such as `jlocal-cli play artist <name>` launch it, wait until the UI and library are ready, then execute; new `jlocal-cli app open` only opens / activates the app without relaunching an existing instance
- 🧭 **Full interface navigation** — `view` now accepts `liked / history / local / albums / artists / playlists / hidden / settings`; new `playlists open <id-or-name>` opens and stays on a playlist detail page; `view albums / artists` match the Albums / Artists segmented switch and `artists open / albums open` match clicking an artist / album name — direct state navigation, not mouse simulation
- 🎛️ **Main-UI Agent actions** — `sidebar collapse|expand|toggle` collapses / expands the sidebar, `queue open|close|toggle` toggles the play-queue panel (panel visibility only, never queue contents; opening from mini exits mini first), `volume mute|unmute|toggle` toggles mute sharing state with the volume button, and `locate` triggers the current view’s “now playing” locator (unavailable in mini / fullscreen lyrics / Settings); `status` reports `is_muted`, `ui.sidebar_collapsed` and `ui.queue_open`
- 🔐 **Same permission boundary** — still whitelist-only in code: entering Settings is display-only and cannot change options; no delete / write / file / code / system access; system scripting to simulate clicks or bypass the CLI is forbidden
- ⚙️ **Settings & Skill synced** — Agent tab gains full-navigation and auto-launch badges, updated permission copy and v1.2.0 version history / About version; the copied Skill documents the new commands and cold-start behavior
- ✅ **Verified** — `npm run check` green; 67 frontend files / 627 tests; Rust 216 passed / 1 ignored, `jlocal-cli` 6 passed; `cargo fmt --check` and `npm run build` passed; cold-start simulation confirmed the CLI launches the sibling app and waits for readiness before sending the command

### v1.1.0 (2026-12-21)
> 🪟 Windows console popup fix + 🎨 album-tinted global surfaces + 🤖 local Agent control whitelist
- 🪟 **Windows terminal popup fix** — child processes (`curl` for artist avatars, `ffmpeg / ffprobe`, `cmd` junctions) now pass `CREATE_NO_WINDOW`, so clicking artist / now-playing / hidden views no longer flashes a stack of console windows
- 🎨 **Album-tinted surfaces everywhere** — `useAlbumSurfaceTheme` derives `--surface-0..3`, `--scrim` and `--scrim-soft` from the current album’s player-bar depth with a 320 ms transition; segmented controls, cards, menus, dialogs, modal scrims and the hidden-view notice now pick up the album hue instead of fixed blacks/greys
- 🖼️ **Sidebar polish** — collapsed logo enlarged to 48 px to match the player-bar album cover; blank-area tooltip now reads “右键切换侧栏状态”
- 🤖 **Settings → Agent & local whitelist control** — new Agent tab with permission badges, an on/off switch (default on) and one-click Skill copy; the Rust service listens only on `127.0.0.1` with a per-run random token, parses requests into a typed `AgentCommand` whitelist, and the frontend dispatches through the same whitelist. `jlocal-cli` exposes read-only queries, basic playback, volume, seek, play modes, lyrics 1/2/3 and mini mode; deletion, writes, file/code access and all unlisted commands or fields are rejected in code
- 📈 **Verified** — 66 frontend test files / 595 tests, `npm run check` green; Rust 216 passed / 1 ignored, `jlocal-cli` 5 passed
- 🪟 **Mini window limits & fullscreen fallback** — mini is capped at 1000×1000 (saved size, resize drag and resize correction all clamp); maximizing / going fullscreen in mini automatically exits back to the main layout, leaving fullscreen / maximized before restoring the normal window size; Windows double-click on the mini cover now exits reliably (window drag starts only after the pointer moves 6 px, so the click is no longer swallowed)
- 🖱️ **Context menus trimmed** — removed “Copy Title - Artist” and “Copy File Path” from the song menu (copy path stays in Song Properties) and “Export as M3U…” from the playlist card menu (the detail toolbar export remains)
- 📌 **Playlist picker anchored near the click** — the add-to-playlist popover measures its natural height and available space above / below the anchor; when neither side fits it stays next to the button and scrolls inside a capped height instead of jumping to the viewport edge
- 🎨 **Consistent sidebar / player-bar feedback & collapse motion** — bottom collapse / shortcuts / settings share the same `NavItem` geometry and transition as the main navigation; nav icons scale with a soft halo on hover; the player-bar cover slides smoothly when the sidebar collapses, and both the cover and the song-info lyric entry show a stronger hover / press affordance with a lyrics icon
- ▶️ **Album / artist detail “Now Playing”** — promoted from the compact corner icon to the same large button used in other view headers, placed to the left of the search box
- ⚙️ **Settings guide updated** — lyrics entry, mini limits / fullscreen exit / Windows double-click, whole-window drag and the v1.1.0 history now describe the current behavior (version stays 1.1.0)
- ✅ **Follow-up verification** — `npm run check` green; 67 frontend files / 607 tests; Rust 216 passed / 1 ignored, `jlocal-cli` 5 passed; `cargo fmt --check` and `npm run build` passed

### v1.0.2 (2026-12-21)
> 🧲 mini / lyrics motion polish + 🎨 smooth song-switch colors & covers + 🎯 anchored custom color palette
- 🔗 **Album / artist / playlist links** — artist names in album detail open the artist page; clicking the cover in playlist detail plays the whole playlist
- 🎲 **Random start for “Play all”** — album, artist, playlist and liked play-all buttons (and detail cover clicks) pick a random starting song while keeping the full sorted queue
- 🖼️ **No more vanishing album covers** — cards keep their loaded cover while mounted even when the global LRU cache evicts older entries after scrolling through a large library
- 💬 **Sidebar hint** — hovering the blank area between navigation and bottom actions shows a right-side “右键切换菜单栏状态” tooltip (works both collapsed and expanded)
- 🎯 **Player bar split hit areas** — the album cover and the song-info block are separate buttons again; the cover keeps its scale / pulse-click / hover-overlay interaction while title / artist / lyric line open lyrics
- 🎨 **Unified player-bar-depth surfaces** — add-to-playlist popover, “Now Playing” button, header / detail search inputs and the lyrics right-click menu derive their background from `colors.playerBar` with smooth color transitions
- 🪟 **Flat lyrics context menu** — the font/offset popover drops `.lg-glass` (no blur / gradient / translucency) and uses a solid flat panel at the same depth as the player bar
- 🪟 **Mini mode without flashes** — mini UI and normal UI mount only after the native window size actually changes; non-linear spring / inertia transitions for entering and leaving mini
- 🎨 **Smooth track switching in all three lyric styles** — keep the previous cover/colors while loading, 520 ms color interpolation and 460 ms cover crossfade instead of flashing
- 🎯 **Fixes** — “Back to current playback” button stays anchored at the bottom-right of the lyrics view; custom theme color opens a palette right beside its button (24 swatches + hex input) instead of the system picker at the window corner
- 📈 **Verified** — 64 frontend test files / 574 tests, `npm run check` green

### v1.0.1 (2026-12-21)
> 🖼️ Custom artist avatar covers + 🖱️ full bottom-left lyrics trigger + 🪟 mini / lyrics overlay / stability fixes
- 🖼️ **Custom artist avatar covers** — right-click an artist card or artist detail avatar → "Change artist avatar cover…" → pick one of the artist's album covers (one row per album); replaces the online photo on cards and detail pages, with reset-to-default and automatic fallback when the chosen song is removed
- 🖱️ **Click anywhere in the bottom-left track info** — cover, title, artist and current lyric all open the lyrics page
- 🪟 **Fullscreen → mini fix** — leaves system fullscreen / maximized and waits for a stable window frame before shrinking; the lyrics font / offset context panel now uses the album-dock liquid glass palette
- 🛡️ **Stability hardening** — silent startup and lazy reconnect without an audio device, 5 MB log rotation, 12 s update-check timeout, 200-entry online artist-avatar cache cap
- 🧊 **More native Liquid Glass** — the three immersive lyric styles now use high-clarity glass with crisp specular rims and fine shadows (no thick white gradients / full rainbow edges; subtler blobs, droplets, caustics and grain); style switcher tooltips are now 样式1 / 样式2 / 样式3
- 🎯 **Album click play/pause motion** — pausing makes the cover spring-shrink, tilt slightly and desaturate/dim across all three lyric styles; resuming bounces back (classic vinyl stops too)
- 🧭 **Smoother sidebar & view switching** — right-click the sidebar to collapse it into a narrow rail with only the logo and round icon buttons (persisted, with tooltips); lazy views are prefetched while idle / on hover and enter with direction-aware fade + slide transitions
- 📈 **Verified** — 53 frontend test files / 532 tests; 208 backend tests (1 ignored); tsc / eslint / prettier / cargo fmt all green

- **1.0.1 追加（联动与 mini 动效）**：专辑详情歌手名可点击进入歌手详情；歌单详情封面可点击播放全部；进入 mini 等窗口缩好后再挂载迷你界面（预热 chunk、并行窗口 IPC），退出 mini 等窗口恢复后播 560ms 弹簧惯性入场动画，不再与窗口 resize 叠帧或先闪超大专辑图

### v1.0.0 (2026-12-21)
> 🎤 Immersive lyrics polish + 🎨 flat add-to-playlist covers + 🖼️ playlist cover picker
- 🎤 **Lyrics controls** — play button, dock and progress bar brightened across all three immersive lyric styles; prev/next icons raised to `white/85`
- 📐 **No more clipped lyric borders** — Classic/Win current-line capsules now reserve horizontal padding (`px-7` / `px-6 py-5`) so long lines and large font sizes never cut the border
- 🖼️ **Back to lyrics page** — clicking the small album cover in the bottom-left of any immersive lyrics dock exits fullscreen and returns to the normal lyrics view (large cover still toggles play/pause)
- ➖ **Removed "Play next" shortcut** from immersive lyrics quick actions (like / hide / add to playlist remain)
- 🎵 **Add-to-playlist panel** — flatter row tiles that automatically show the same playlist cover as the Playlists page (including custom covers)
- 🎨 **Playlist cover picker** — right-click a playlist card → "Change playlist cover…" → pick a song from the playlist (album cover + title + artist), with a reset-to-default option; stored in a new `playlists.cover_song_path` column with automatic fallback to the first song
- 📈 **Verified** — 52 frontend test files / 511 tests; 205 backend tests (1 ignored); tsc / eslint / prettier / cargo fmt all green

### v0.15.1 (2026-12-20)
> 🖼️ Artist avatars with album-cover fallback + 🔃 unified header sorting + cache moved into the music folder
- 🖼️ **Artist avatars** — artist cards and artist details use online singer photos matched from NetEase Cloud Music public search (normalized name / alias matching), instead of always reusing album covers; cached as 300×300 JPEG
- 📁 **Cache location** — avatars are cached in `<Music Folder>/.jlocal/artist_avatars/` alongside `music.db` so they travel with the library and never bloat the project or app bundle (dev iteration 0.15.1.2); legacy app-data cache is copied over on first read
- 🪜 **Album-cover fallback** — online artist images have higher priority; when no image is matched (or the app is offline), the card falls back to the previous album cover, then to a tonal placeholder icon (dev iteration 0.15.1.3)
- 🔃 **Sorting cleanup** — removed the "More sort" chip row; title / artist / album / liked / play count / duration are unified as header sorts, and the duration icon now sorts in every song view
- 📈 **Verified** — 44 frontend test files / 450 tests; 198 backend tests (1 ignored live test); tsc / eslint / prettier / cargo fmt all green

### v0.15.0 (2026-12-20)
> 🔥 Hot Shuffle play mode + 🎲 random starting song for playlist Play All
- 🔥 **Hot Shuffle** — fourth play mode (list → repeat-one → shuffle → hot-shuffle); weighted random without replacement: play count &gt;50 weighs 2×, &gt;200 weighs 3× (capped); current track stays first; mini mode shares the same four modes
- 💬 **Tooltip** — hovering the Hot Shuffle button for 0.5 s explains "increases the weight of frequently played tracks"
- 🎲 **Playlist Play All** — starts from a random song in the playlist (respecting the current sort) while keeping the full playlist in the queue, avoiding always repeating the first row
- 📈 **Verified** — 43 frontend test files / 444 tests; no backend changes (192 tests)

### v0.14.0 (2026-12-20)
> 📍 Now Playing locate button + 📜 pinned current track in play history + 💬 header tooltips + 🎵 lyrics layout polish
- 🎵 **Lyrics stage** — widened the cover column (37%, min 344 px, left padding 40 px) so the album cover sits further right and is not clipped at small window widths
- 📍 **Now Playing locate** — title-bar / detail-header button scrolls to and briefly highlights the current song in Local / Liked / Hidden / History, its album or artist card, or the playlist containing it
- 📜 **Play history** — pins the currently playing song to the first row (removing duplicate older entries for the same path)
- 💬 **Tooltips** — header icons (add to playlist, like, hide, remove, duration sort) now show text hints; locate targets pulse briefly
- 📈 **Verified** — 41 frontend test files / 431 tests; 192 backend tests

### v0.13.0 (2026-12-20)
> 🔍 Search & backup upgrade + ✅ batch operations + 🎤 lyric offset + ⚡ large-library controls
- 🔍 **Search** — space-separated multi-keyword AND across fields (e.g. "周杰伦 晴天"), matched-text highlight, whole-word handling for single Latin letters, `ü` / `v` equivalence, and match counts
- ✅ **Batch operations** — select all / invert / clear (keeping multi-select mode) alongside batch like, hide, queue, add to playlist and remove from playlist
- 💾 **Cross-platform backup / restore** — backup schema v2 stores secondary-folder targets; restore previews the backup, lets you pick the new main folder and each old secondary folder, creates links when needed, remaps Windows ↔ macOS paths, and restores likes, hidden tracks, playlists, play counts and history
- 🎤 **Lyric offset** — shared ±5 s offset (0.5 s steps) across player bar, mini lyrics and lyrics page; right-click menu adds earlier / reset / later
- ⚡ **Large libraries** — cancellable scans; thumbnail cache capped at 256 MB with LRU cleanup
- 🗂️ **Sorting (superseded)** — added duration header sort, a temporary "More sort" row (removed in v0.15.1), track-number and recent-play data
- 📚 **Docs** — added `docs/FEATURES_AND_LOGIC.md` covering features, data flow and per-version changes
- 📈 **Verified** — 39 frontend test files / 421 tests; 191 backend tests

### v0.12.0 (2026-12-20)
> 🗂️ Library backup & relocation + 🖥️ System media controls, tray, autostart, file association + 🎵 Gapless, ReplayGain, output device picker
- 🗂️ **Library backup / restore** — export playlists, likes, hidden songs, play counts, play history and unhide overrides to JSON; restore rescans the current library and rematches paths (full path → old relative path → unique filename / parent folder)
- 🧭 **Missing-song relocation** — detect songs no longer on disk and rematch them in a new folder while keeping likes, playlists, play counts and history; folders outside the primary music folder are registered as secondary-folder links
- 👀 **Optional folder watch** — every 10 s hashes only directory paths + mtimes (no per-file stat); changes are debounced 1.5 s and rescanned incrementally
- 🎛️ **System media keys & Now Playing** — MediaPlayer on macOS (lock screen / Control Center / headset / keyboard keys) and SMTC on Windows; play, pause, stop, previous, next and seek
- 🖥️ **System tray & close-to-tray** — show window, play/pause, previous, next, quit from the tray; optional "minimize to tray on close"
- 🚀 **Autostart switch** — LaunchAgents on macOS, current-user Run key on Windows, autostart desktop entry on Linux
- 🔗 **Audio file association** — open mp3 / flac / wav / m4a / aac / ogg / opus / dff / dsf files from the OS; external files play via `play_external_file` without touching library play counts/history
- 🎵 **Gapless playback** — pre-decodes the next track and schedules it with kira's delayed start 0.8 s before the end; re-prepares after resume / seek / option changes and syncs queue, history and media info on seamless advance
- 🔊 **ReplayGain** — Track / Album modes (Off / Track / Album), falls back to track gain when album gain is missing, gain clamped to [-24, +12] dB
- 🎚️ **Audio output device picker** — list / refresh devices in Settings; switching decodes first, swaps the AudioManager and resumes at the same position; falls back to system default on startup if the saved device is unavailable
- ⚙️ **Settings** — new Playback, System Integration and Library Maintenance cards; version bumped to v0.12.0
- 📈 **Verified** — 188 backend / 387 frontend tests; clippy / fmt / tsc / eslint / prettier all green (Windows-only SMTC / registry / junction code not compiled on this Mac; no packages generated)

### v0.11.2 (2026-12-20)
> 🩺 Persistent log file + frontend error reporting + one-click diagnostics export
- 📝 **Persistent log file** — logs go to `logs/jlocal.log` in the app data directory, opened at the earliest startup stage; rotates one `.1` backup at 5MB, with per-line length caps
- 🐞 **Crash and frontend error capture** — a panic hook records location, message and backtrace; global `error` / `unhandledrejection`, ErrorBoundary crashes and failed operations are reported with dedupe and rate limiting
- 📤 **One-click diagnostics export** — "Export Diagnostics" in the settings log tab bundles in-memory logs, the persistent log, frontend operation logs and the latest 3 macOS crash reports to the Desktop
- 📋 **Copy error info** — the ErrorBoundary screen gains a "Copy error info" button (name, stack, component stack, timestamp)
- 🛠️ **Local collection script** — `npm run diagnostics` (`scripts/collect-diagnostics.sh`) gathers system info, processes, app version, logs and crash reports into a timestamped zip
- 📈 **Verified** — 167 backend / 378 frontend tests; clippy / fmt / tsc / eslint / prettier all green

### v0.11.1 (2026-12-20)
> 🐛 Windows multi-instance / stale secondary folders / macOS resize freeze fixes + 🌌 Windows-adapted immersive lyrics
- 🪟 **Fix multiple Windows instances** — single-instance lock; launching again restores and focuses the existing main window
- 📁 **Fix Windows secondary folders shown as `unknown` and undeletable** — only real symlinks / junctions count as secondary folders, deleted by link type
- 🪟 **Fix macOS window resize freeze** — startup / mode-switch check repairs corrupted AppKit `resizeIncrements`; mini window sizing gains finite-number validation and race protection
- 🌌 **Two immersive lyrics layouts** — an "Original / Win" switch next to the font minus / plus buttons, remembered across launches; the Windows layout adapts to the native title bar with a top info bar, large cover + info card, clean rounded lyric panel and embedded bottom player, dropping the spinning vinyl, diagonal glass ribbons and glow orbs; no overlap at the 900×600 minimum size. Windows defaults to the Win layout, macOS to the Original layout

### v0.11.0 (2026-12-19)
> 📊 Song-count default sorting + 🧑‍🎤 Dedicated artist sort + ✅ Batch selection + 🎵 3-line mini lyrics
- 📊 **Artists-first default on the Albums page** — every visit lands on the Artists view (Artists tab before Albums); both views default to song count descending, with ties broken by artist name, then album name
- 🧑‍🎤 **Dedicated artist-name sort in song lists** — asc / desc / default cycle on its own header button, no longer hidden in the title-sort cycle
- ✅ **Batch selection in song lists** — explicit multi-select mode, row click to check, row checkboxes, Cmd-click and Shift-range; batch like, hide, queue and add to playlist
- 🎵 **Three-line lyrics in mini mode** — previous / current / next line with the current line highlighted; long lines wrap instead of being truncated
- 🎛️ **Three play modes in mini mode** — the same list / repeat-one / shuffle cycle as the main player, with matching icons and active highlight
- 🎬 **Animated mini ↔ normal switch** — the outgoing view fades and shrinks first, then the window swaps and the incoming view settles in (mini cover with a subtle spring); transform / opacity only
- 🔢 **Play count in the Local list** — counts are accumulated in `play_counts` on the backend, fetched in one query at startup, and +1 locally after each successful play
- 📝 **More stable add-to-playlist popover** — "Liked" is always the first option; wheel scrolling stays inside the playlist options; no full-screen overlay, with a lightweight bottom-right text toast confirming the result
- 🖱️ **Clickable mini lyrics** — the player-bar lyric line and mini-mode lyrics both open the lyrics view
- 🌌 **Immersive full-screen lyrics** — a top-right fullscreen button expands lyrics over the sidebar and player bar, with a blurred enlarged cover backdrop, layered album-tinted glows, glass-white grid / diagonal ribbons / arcs / dot matrix; the cover stage adds offset glass slabs, concentric rings and a slowly spinning vinyl record, paired with a glass track-info card; the glass lyric panel adds a LYRIC FLOW line counter, top/bottom fade masks, an album-tinted capsule around the active line and gesture hints, while the bottom dock gets a mini cover and album-tinted progress bar; font size, wheel browsing, line seeking and cover play/pause keep working; top-right pill or Esc returns to normal; animations use transform / opacity only
- ➖ **Lyric font minus / plus buttons** — a minimal minus / plus pill at the bottom-right of both normal and immersive lyrics adjusts and persists the font size (right-click menu still available)
- 🔗 **Clickable artist / album in lyrics** — clicking an artist opens that artist's detail (each collaborator is clickable separately), clicking the album opens the album detail; works in both normal and immersive lyrics
- 🪟 **Windows adaptation** — native dark title bar + non-transparent window config, Segoe UI / Microsoft YaHei font stack, arrow-free scrollbars, Ctrl / Shift shortcut labels, mini-mode 1:1 resize fallback, multi-size `icon.ico`, NSIS Chinese installer config
- 📈 **Verified** — 34 test files / 365 frontend tests; tsc / eslint / prettier all green

### v0.10.2 (2026-12-19)
> 🗂️ Data stored in the music folder + 🎨 Follow-Album theme + 🪟 Floating mini mode + 🖱️ Interaction details
- 🗂️ **Settings, playlists and likes now live in the music folder** — stored under `.jlocal` so they survive updates or reinstalls; migrated automatically on first launch, old database kept as backup
- 🎨 **"Follow Album" theme** — accent color adapts to the current cover's dominant hue, falling back to blue when there is no cover or the cover is grayscale; saturation and lightness aligned with the presets
- 🪟 **Mini mode redesigned as floating album art** — the window shrinks into a transparent rounded cover card; hover reveals the track title, playback controls and a slim progress line, double-click or click the expand button to exit
- 🎵 **Single-line lyrics in the player bar** — plus a subtle hover overlay on the bottom-left cover that opens the lyrics view
- 🔗 **Inline navigation** — click an album name in a row to open the album, click an artist name to see all of that artist's songs
- 💿 **Artists view in Albums** — duet tracks belong to every participating artist; album cards only zoom their cover on hover
- 🖱️ **Interaction details** — wider window drag area (sidebar, lyrics view, mini card), press/hover feedback with a theme pulse ring on player buttons, hover feedback even when the window is unfocused (macOS), clearer play-mode icons
- ⚙️ **Settings page** — secondary folders merged into the music folder card; theme colors shown as a row of round swatches (Blue / Orange / Neon Green / Custom / Follow Album)
- 📈 **Verified** — 158 backend / 305 frontend tests; clippy / fmt / tsc / eslint / prettier all green

### v0.10.1 (2026-12-19)
> 💿 Albums view + 📚 Playlists + 🖼️ Cover clarity + 🎨 Material 3 Expressive
- 💿 **Albums view** — songs grouped by album + artist in a cover grid with detail page, sorting, search and one-click album playback
- 📚 **Playlists** — create / rename / delete, batch add, remove single or multiple tracks; persisted in the database
- 🖼️ **Sharper covers** — 512px covers for album/playlist cards and the lyrics view, list thumbnails 56px → 112px
- 🎵 **Playback fixes** — progress bar speed, failed track switch polluting queue/history, playback after clearing the queue, DSD seek units, UTF-16 lyrics garbling, volume race
- 🎨 **UI** — Material 3 Expressive design language, 5-step corner radius scale, full-width straight player bar
- 📈 **Verified** — 158 backend / 208 frontend tests all green

### v0.10.0 (2026-12-13)
> 🔴 Data safety + 🎵 Playback races + 🖼️ Metadata guards + 🖥️ UI fixes
- 🔴 **Switching music folder no longer wipes data** — equivalent paths (symlinks, `..`, trailing slashes) are compared canonically. Previously the whole library was judged "outside" the new folder and its likes/play history were cascade-deleted with no way back
- 🔴 **Deleting a whole album folder now cleans up** — no more ghost rows that are visible but rejected by path validation; still strictly preserved when an external drive is unmounted or a secondary folder's symlink target is unreachable
- 🔴 **Folder-switch cleanup runs under the scan lock** — an in-flight scan can no longer write the deleted songs back
- 🎵 **No more song jump-back** — switching songs while an NCM file is still decrypting is no longer overridden by the earlier request
- 🎵 **Clicking a row keeps the queue** — the same track set only updates the current index and queue source, so shuffle no longer re-shuffles on every click
- 🎵 **Like button handles hidden songs** — liking the currently playing hidden song also unhides it
- 🖼️ **Placeholder metadata can no longer overwrite real tags** — a failed NCM parse only refreshes cover/mtime/size; cache writes are atomic and reject empty output
- 🖼️ **Cover / lyrics / hidden-list fixes** — no full-size cover fallback for thumbnails, cover candidates probed before canonicalizing, `cover.jpg` and lyrics read via canonical paths, batch hide only writes known songs
- 🖥️ **UI fixes** — long lists no longer go blank after scrolling, play history has no duplicate rows, Esc clears the search box
- 📈 **Verified** — 140 backend / 152 frontend tests; clippy / fmt / tsc / eslint / prettier all green

### v0.9.8 (2026-12-03)
> 🎵 Native NCM playback + 🏷️ Metadata import + 🖱️ Interaction fixes
- 🎵 **NCM works out of the box** — built-in `ncm2mp3-core` decryption to the app cache, no external `um`; no unlock entry in the UI
- 🏷️ **NCM metadata/cover imported** — title, artist, album, duration and embedded cover parsed during scanning
- 🖱️ **Click to play** — encrypted formats are no longer flagged as unsupported; a single click plays (Cmd/Ctrl/Shift still multi-select)
- 💬 **Toast fixes** — moved above the player bar, emoji removed from like/hide hints
- 🔒 **Backend only** — `um`/FFmpeg conversion kept internal; decrypted output never enters the library
- 📈 **Verified** — 127 backend / 143 frontend tests all green

### v0.9.7 (2026-12-03)
> 🖼️ Cover file cache + 🔍 Single-flight scanning + 🗃️ Data model cleanup
- 🖼️ **Covers moved out of the DB** — `songs.cover` stores a `file:` token only, background migration of legacy base64
- 🔍 **Single-flight, cancellable scans** — startup and manual scans are serialized; IPC returns summary counts instead of the whole library
- 🗃️ **Dead columns dropped** — unused `songs.play_count`, `hidden_songs.is_auto_hidden`, `settings.play_mode` removed
- 🛡️ **Hardening** — atomic thumbnails, 1 MB lyrics limit, stricter path whitelist
- 📈 **Verified** — 112 backend / 143 frontend tests all green

### v0.9.6 (2026-10-14)
- 🔴 Cleanup guard: a wrong empty folder can no longer delete the whole library
- 🔴 Log panel restored (tracing events into an in-memory ring buffer)
- 🔴 Symlinked secondary folders manageable at any depth
- 🧹 Dead code removal, entry bundle −44%

### v0.9.5 (2026-09-23)
- 🔴 DSD playback fixed (no more noise / 8× speed)
- 🔴 External-drive config no longer overwritten when unmounted
- 🔴 Secondary-folder deletion restored
- ⚡ Scan dedup via `stat(dev, ino)`: 824 ms → 121 ms on 6,000 tracks

## 🤝 Contributing

Issues and Pull Requests are welcome!

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## 📄 License

[MIT License](LICENSE)

---

*Made with ❤️ using Tauri + React*
