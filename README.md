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

<div align="center">
  <table>
    <tr>
      <td><img src="screenshots/本地音乐.png" alt="Local Music" width="380"/></td>
      <td><img src="screenshots/我喜欢.png" alt="Liked Songs" width="380"/></td>
      <td><img src="screenshots/播放历史.png" alt="Play History" width="380"/></td>
    </tr>
    <tr>
      <td align="center"><b>🎵 Local Music</b></td>
      <td align="center"><b>❤️ Liked Songs</b></td>
      <td align="center"><b>📋 Play History</b></td>
    </tr>
    <tr>
      <td><img src="screenshots/歌词界面.png" alt="Lyrics View" width="380"/></td>
      <td><img src="screenshots/歌曲播放.png" alt="Playing" width="380"/></td>
      <td><img src="screenshots/歌曲暂停.png" alt="Paused" width="380"/></td>
    </tr>
    <tr>
      <td align="center"><b>🎤 Lyrics View</b></td>
      <td align="center"><b>▶️ Playing</b></td>
      <td align="center"><b>⏸️ Paused</b></td>
    </tr>
    <tr>
      <td><img src="screenshots/专辑封面改变背景颜色.png" alt="Album Cover Background" width="380"/></td>
      <td><img src="screenshots/不同颜色专辑的效果.png" alt="Different Album Colors" width="380"/></td>
      <td><img src="screenshots/设置.png" alt="Settings" width="380"/></td>
    </tr>
    <tr>
      <td align="center"><b>🎨 Album Cover Background</b></td>
      <td align="center"><b>🌈 Different Album Colors</b></td>
      <td align="center"><b>⚙️ Settings</b></td>
    </tr>
    <tr>
      <td><img src="screenshots/本地歌单.png" alt="Local Playlist" width="380"/></td>
      <td><img src="screenshots/隐藏歌曲.png" alt="Hidden Songs" width="380"/></td>
      <td></td>
    </tr>
    <tr>
      <td align="center"><b>📁 Local Playlist</b></td>
      <td align="center"><b>🙈 Hidden Songs</b></td>
      <td></td>
    </tr>
  </table>
</div>

## ✨ Features

- 🚀 **Lightweight & Fast** - Built with Tauri 2, small bundle size, quick startup
- 🎵 **Wide Format Support** - MP3, FLAC, WAV, OGG, AAC, M4A, ALAC, DSF/DFF/DSD and more, with built-in NCM decryption
- 🎤 **Lyrics Support** - LRC lyrics files and embedded lyrics with auto-scroll and drag-to-seek
- 🎨 **Theme System** - 3 preset themes (Blue / Orange / Neon Green) + custom color picker + "Follow Album" mode that adapts the accent color to the current cover, dynamic album-color backgrounds
- 🪟 **Mini Floating Mode** - Click the logo in the top-left to shrink the window into a floating album-art card; hover to reveal the track title and playback controls, double-click the cover to return
- ❤️ **Library Management** - Favorites, play history, hidden songs, multi-folder support, incremental scanning and cleanup
- 💿 **Album View** - Songs grouped by album + artist in a cover grid, sortable by album/artist/track count with search; open an album to browse its tracks and play the whole album in one click
- 📚 **Playlists** - Persistent user playlists: create / rename / delete; multi-select songs in Local, Albums, Liked or History to batch-add them to a playlist; search your library to add songs inside a playlist, remove tracks individually or in bulk, and play a whole playlist in one click
- ▶️ **Independent Play Queues** - Each view (Local/Albums/Playlists/Liked/Hidden/History) has its own play queue
- 🔒 **Privacy First** - All data stored locally

## 🖱️ Interactions

- 🖱️ **Scroll to Seek** - Hover over the progress bar and scroll the mouse wheel to fast-forward/rewind
- 🔊 **Scroll to Adjust Volume** - Hover near the volume bar and scroll the mouse wheel to adjust volume
- 🎤 **Click Album to Play/Pause** - Click the album cover in the lyrics view to toggle play/pause
- 🔄 **Mini Icon for Lyrics** - Click the small album icon in the bottom-left to enter or exit the lyrics view
- 👁️ **Hover to Reveal Lyrics** - Hover the mouse over the lyrics view to display all lyrics clearly
- ✋ **Drag Lyrics to Seek** - Drag the lyrics to a specific line to start playing from that position

> 💡 Currently developed and tested on macOS Apple Silicon. Windows/Linux support coming soon.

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
├── src/                    # Frontend code
│   ├── api/                # API wrappers
│   ├── components/         # Reusable components
│   ├── stores/             # State management (Zustand)
│   ├── views/              # Page views
│   └── hooks/              # Custom hooks
├── src-tauri/              # Backend code (Rust)
│   ├── src/
│   │   ├── commands/       # Tauri commands
│   │   ├── database.rs     # Database operations
│   │   ├── player.rs       # Audio player
│   │   ├── converter.rs    # NCM playback cache + hidden conversion
│   │   ├── cover_store.rs  # Cover file cache
│   │   ├── scanner.rs      # Folder scanning
│   │   └── metadata.rs     # Metadata extraction
│   └── icons/              # App icons
├── public/                 # Static assets
└── docs/                   # Documentation
```

## 🚀 Development

### Prerequisites
- Node.js 18+
- Rust 1.70+
- macOS (Apple Silicon)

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
