<div align="center">
  <img src="logo/Jlogo.PNG" alt="JlocalMusic Logo" width="120"/>
  <h1>JlocalMusic Music Player</h1>
</div>

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Tauri](https://img.shields.io/badge/Tauri-2.0-blue.svg)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev)

<div align="right">
  <a href="README-zh.md">🇨🇳 中文</a>
</div>

A local music player built with Tauri 2 + React 19, focused on a clean and efficient local music management experience.

## 📸 Screenshots

<div align="center">
  <p><b>🎵 Local Library</b></p>
  <table>
    <tr>
      <td><img src="screenshots/local-library.jpg" alt="Local music page with track list, multi-select, search, play counts and Now Playing locate" width="420"/></td>
      <td><img src="screenshots/local-playing.jpg" alt="Local music page with the current track highlighted and synced lyrics in the bottom bar" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub>Local library · search / multi-select / play counts</sub></td>
      <td align="center"><sub>Current track highlight · synced lyric line in the player bar</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/albums-view.jpg" alt="Albums page with album grid, sorting controls and search" width="860"/><br/>
    <sub><b>💿 Albums</b> — artist / album switch, song-count &amp; name sorting, Now Playing locate and quick search</sub>
  </p>
  <p>
    <img src="screenshots/playlists-view.jpg" alt="Playlists page with cover grid, song counts, new playlist and search" width="860"/><br/>
    <sub><b>📚 Playlists</b> — cover grid, song counts, new playlist and quick search</sub>
  </p>
  <p><b>🎤 Standard Lyrics</b></p>
  <table>
    <tr>
      <td><img src="screenshots/lyrics-standard-1.jpg" alt="Standard lyrics view with cover, track info and synced lyrics" width="420"/></td>
      <td><img src="screenshots/lyrics-standard-2.jpg" alt="Standard lyrics view with lyrics highlighting and font controls" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub>Cover + synced lyrics</sub></td>
      <td align="center"><sub>Clickable artists &amp; albums · − / + font size</sub></td>
    </tr>
    <tr>
      <td><img src="screenshots/lyrics-standard-blue.jpg" alt="Standard lyrics view in a blue theme" width="420"/></td>
      <td><img src="screenshots/lyrics-standard-3.jpg" alt="Standard lyrics view in a red album theme" width="420"/></td>
    </tr>
    <tr>
      <td align="center"><sub>Blue theme · synced lyric highlighting</sub></td>
      <td align="center"><sub>Album-tinted theme</sub></td>
    </tr>
  </table>
  <p><b>🌌 Immersive Lyrics</b></p>
  <table>
    <tr>
      <td><img src="screenshots/immersive-lyrics-1.jpg" alt="Original immersive lyrics layout with blurred cover backdrop, glass panels and red album theme" width="430"/></td>
      <td><img src="screenshots/immersive-lyrics-2.jpg" alt="Original immersive lyrics layout with yellow album theme and glass lyric panel" width="430"/></td>
    </tr>
    <tr>
      <td align="center"><sub>Original layout · blurred cover backdrop · glass panels</sub></td>
      <td align="center"><sub>Original layout · album-color-reactive theme</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/immersive-lyrics-win.jpg" alt="Win immersive lyrics layout with cover, info card and compact lyric panel" width="760"/><br/>
    <sub><b>Win layout</b> — compact lyric panel adapted to the native Windows title bar</sub>
  </p>
  <p>
    <img src="screenshots/lyrics-queue-panel.jpg" alt="Play queue side panel overlaying the lyrics view" width="760"/><br/>
    <sub><b>📋 Play Queue</b> — side panel with the current track highlighted, queue positions and quick remove</sub>
  </p>
  <p><b>🪟 Mini Floating Mode</b></p>
  <table>
    <tr>
      <td><img src="screenshots/mini-cover.png" alt="Mini mode showing only the album cover" width="220"/></td>
      <td><img src="screenshots/mini-controls.png" alt="Mini mode with track title, playback controls and play mode" width="220"/></td>
      <td><img src="screenshots/mini-lyrics.png" alt="Mini mode showing three lines of synced lyrics" width="220"/></td>
    </tr>
    <tr>
      <td align="center"><sub>Cover only</sub></td>
      <td align="center"><sub>Title + playback controls</sub></td>
      <td align="center"><sub>Three-line synced lyrics</sub></td>
    </tr>
  </table>
  <p>
    <img src="screenshots/settings.jpg" alt="Settings page with theme color, UI zoom, playback options and audio output device" width="760"/><br/>
    <sub><b>⚙️ Settings</b> — theme color, UI scale, Gapless playback, ReplayGain and audio output device</sub>
  </p>
</div>

## ✨ Features

- 🚀 **Lightweight & Fast** — Tauri 2 + React 19 + Rust, small bundle, quick startup, and a native dark UI on macOS and Windows
- 🎵 **Wide Format Support** — MP3, FLAC, WAV, OGG, AAC, M4A, ALAC, DSF/DFF/DSD and more, with built-in NCM decryption
- 🎤 **Lyrics Support** — LRC files and embedded lyrics, auto-scroll, click/drag to seek, ±5 s offset tuning, font-size − / + buttons, clickable artist / album names, and clicking anywhere in the bottom-left track info block (cover / title / artist / current lyric) opens the lyrics page
- 🌌 **Standard & Immersive Lyrics** — a standard lyrics page with cover and synced lyrics; the top-right fullscreen button opens an immersive view over the sidebar and player bar with a blurred enlarged cover backdrop, album-color-reactive glass panels, and an **Original / Win** layout switch tuned for the native Windows title bar
- 🪟 **Mini Floating Mode** — click the logo to shrink into a floating album-art card; hover reveals title and playback controls, three-line synced lyrics wrap instead of truncating, all four play modes match the main player, and entering / leaving mini mode uses a subtle transform-and-opacity transition
- ▶️ **Playback Modes** — list playback, repeat-one, shuffle, and **Hot Shuffle** (weighted toward frequently played tracks: play count &gt;50 weighs 2×, &gt;200 weighs 3×, capped at 3×); hovering the Hot Shuffle button for 0.5 s explains the weighting
- 🎚️ **Playback Quality** — Gapless playback (pre-decoded next track scheduled before the end), ReplayGain (Off / Track / Album), audio output device picker, scroll-to-seek and scroll-to-volume
- ❤️ **Library Management** — Liked songs, play history (current track pinned at the top), hidden songs, play counts shown in Local Music, multi-folder and secondary-folder links, incremental scanning with progress and cancel, optional folder watch, and automatic cleanup
- 💿 **Albums & Artists** — the Artists view opens first on the Albums page; grouped by album + artist, sortable by song count or name with search; open a detail page to browse tracks, locate the current song, and play the whole album or artist
- 🧑‍🎤 **Artist Avatars** — matched by normalized artist name / alias from the NetEase Cloud Music public search and cached in `<Music Folder>/.jlocal/artist_avatars/`; when no artist image is available (offline / unmatched / unknown), the card falls back to the previous album cover, then to a tonal placeholder icon; right-click an artist card or artist detail avatar → "Change artist avatar cover…" to pick one of that artist's album covers (or reset to default), persisted in the library database
- 📚 **Playlists** — persistent create / rename / delete; the add-to-playlist popover lists **Liked** first and keeps wheel scrolling inside the playlist options; search the library to add songs, remove tracks individually or in bulk, and **Play All** starts from a random song instead of always the first row
- ✅ **Batch Selection** — explicit multi-select mode, row checkboxes, Cmd/Ctrl-click and Shift-range; select all / invert / clear; batch like / unlike, hide / restore, add to queue, add to playlist, and remove from playlist
- 🔍 **Search** — pinyin and initials matching, multi-keyword AND queries across title / artist / album / playlist, matched-text highlighting, and a "matched X / Y" count
- 🗂️ **Data & Backup** — the library database and artist avatar cache live inside `<Music Folder>/.jlocal/`; cross-platform backup / restore (Windows ↔ macOS) includes secondary-folder links and keeps likes, hidden tracks, playlists, play counts and play history; missing songs can be relocated to a new folder
- 🎨 **Theme & Interface** — Blue / Orange / Neon Green presets, custom color picker, Follow Album theme, UI scaling 0.7×–1.3×, Material 3 Expressive layout, header-icon tooltips, and a **Now Playing** locate button in list, album, artist and playlist views
- 🧩 **Independent Play Queues** — each view (Local / Albums / Playlists / Liked / Hidden / History) keeps its own queue; clicking a row updates the current index instead of reshuffling
- 🖥️ **System Integration** — system media keys and Now Playing (macOS MediaPlayer / Windows SMTC), tray menu with optional close-to-tray, autostart switch, audio file association, and single-instance lock
- 🩺 **Diagnostics** — persistent log file, crash and frontend error capture, one-click "Export Diagnostics", and "Copy error info" on the error screen
- 🔒 **Privacy First** — library data, playlists, play counts and caches stay on your machine; no account is required. Online artist-avatar lookup only queries NetEase Cloud Music public search and caches the image locally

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

> 🔒 Encrypted-format handling stays in the backend; no unlock entry is exposed in the UI. NCM requires no external tool.

## 📦 Project Structure

```
Jlocal/
├── src/                    # Frontend code (React 19 + TypeScript)
│   ├── api/                # API wrappers (Tauri invoke)
│   ├── components/         # Reusable UI components
│   ├── stores/             # State management (Zustand)
│   ├── views/              # Page views (Local / Liked / Albums / Playlists / Lyrics / Settings…)
│   └── hooks/              # Custom hooks (covers, lyrics, sorting, play counts…)
├── src-tauri/              # Backend code (Rust)
│   ├── src/
│   │   ├── commands/       # Tauri commands
│   │   ├── database.rs     # SQLite operations & migrations
│   │   ├── player.rs       # Audio player (kira)
│   │   ├── scanner.rs      # Incremental folder scanning
│   │   ├── metadata.rs     # Metadata & embedded cover extraction
│   │   ├── cover_store.rs  # Cover file cache
│   │   ├── artist_avatar.rs# Online artist avatar lookup + cache
│   │   ├── library_backup.rs # Cross-platform library backup / restore
│   │   ├── media_controls.rs # System media keys & Now Playing
│   │   ├── tray.rs         # System tray
│   │   ├── app_log.rs      # Persistent logs & crash capture
│   │   └── window_health.rs# Window resize safety
│   └── icons/              # App icons
├── public/                 # Static assets
├── screenshots/            # README screenshots
└── docs/                   # Feature, logic and development documentation
```
## 🚀 Development

### Prerequisites
- Node.js 18+
- Rust 1.70+
- macOS (Apple Silicon) or Windows 10/11

### Local Setup

```bash
# Clone repository
git clone https://github.com/JereoZero/JMusic.git
cd JMusic

# Install dependencies
npm install

# Development mode
npm run tauri:dev

# Build
npm run tauri:build
```

### Common Commands

```bash
npm run dev          # Frontend development
npm run typecheck    # Type checking
npm test             # Run tests
npm run lint         # Linting
```

> Maintainer release flow (version bump, tag, GitHub Release) is documented in [CONTRIBUTING.md](CONTRIBUTING.md#-version-release-maintainers).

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
- [es-toolkit](https://es-toolkit.slash.page) - Utilities (MIT)
- [Vite](https://vitejs.dev) - Build Tool (MIT)
- [Vitest](https://vitest.dev) - Testing Framework (MIT)

### Backend
- [Tauri](https://tauri.app) - Desktop Framework (MIT/APACHE-2.0)
- [Rust](https://www.rust-lang.org) - Programming Language (MIT/APACHE-2.0)
- [kira](https://docs.rs/kira/) - Audio Playback (MIT)
- [Symphonia](https://github.com/pcherten/Symphonia) - Audio Decoding (MPL 2.0)
- [ncm2mp3-core](https://docs.rs/ncm2mp3-core/) - NCM Decryption (Apache-2.0)
- [lofty](https://docs.rs/lofty/) - Audio Metadata (MIT)
- [sqlx](https://github.com/launchbadge/sqlx) - Database (MIT/APACHE-2.0)
- [tokio](https://tokio.rs) - Async Runtime (MIT)
- [chardetng](https://docs.rs/chardetng) - Encoding Detection (MIT/APACHE-2.0)

## 📝 Version History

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
- 📈 **Verified** — 64 frontend test files / 574 tests, `npm run check` green; release app rebuilt as v1.0.2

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

## 🤝 Contributing

Issues and Pull Requests are welcome!

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

## 📄 License

[MIT License](LICENSE)

---

*Made with ❤️ using Tauri + React*
