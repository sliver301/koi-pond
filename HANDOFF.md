# Koi: handoff notes (stage 2 done, installer built)

Brief: "Build your own Koi – Windows PC version" PDF (7 parts). Stage 1 was written on the
offline work PC; stage 2 and the installer were done on the home PC (internet available).
See README.md for the user-facing overview.

## Decisions agreed with the user
- Name **Koi**, app id `com.koi.koi`.
- **One pond spanning all monitors.** Fish can cross between screens. Gaps from mismatched
  resolutions act as walls. Must work with any layout and resolution.
- Dances: formations **never centred on the bezel**. With 2+ screens, moves alternate between
  mirrored on every screen and gathered on one screen (taking turns).
- Themes in the tray: Turquoise lagoon, Deep blue, Night pond + fireflies, Garden pond + stones.
- **Day track**: Off / Light over chosen theme / Auto-switch themes. Follows the real sun.
- Location: Windows Location, then the Windows time zone, then a city list. Default Cairo. Offline.
- Feeding Frenzy screen is a tray option: monitor under the cursor / primary / span all.
- **No self-update folder watcher and no boot.js.** Instead a per-user **NSIS installer (no
  admin)**; a newer installer asks "Koi X is installed, update to Y?", closes Koi, keeps
  settings (%APPDATA%\Koi) and relaunches. Built with electron-builder (`build/installer.nsh`).
- **Smoothness over the PDF's 12 fps** (user found 12 fps nauseating): 20 fps calm, 30 dancing,
  15/20 on battery, plus a tray "Smoothness" option for 30 fps always. Must stay light.
- **Changing the fish count**: new fish swim in from beyond an outer monitor edge; extra fish swim
  out over the nearest outer edge and are removed. Same for the pufferfish. Never pop in/out.

## Status (home PC, Windows build 26300, 1920x1080 + 1280x1024)
- WorkerW attach **works** via the 24H2 Progman layout. Fix that made it span both monitors:
  `resizable: true` + `enableLargerThanScreen` + `setBounds` before attaching (Electron clamps a
  new window to one monitor's work area, and a non-resizable window refuses the stretch).
  The work PC's "SetParent error 87" was with a test WinForms window, never the Electron one.
- Music: loopback capture works with no prompt; tempo/phase beat clock; 10 dances; shockwave +
  flash + puffer on strong bass hits; demo beat.
- Feeding Frenzy: title / play / game over, 7 levels, POND BOSS, fair hunters, 3x5 font HUD,
  crosshair, best score in localStorage, chip.js soundtrack (150 BPM) + SFX. ESC / M work.
- Installer: `npm run dist` → `dist\Koi-Setup-<version>.exe` (~121 MB). **Installed and tested on
  the home PC**: 0.2.0 installed to `%LOCALAPPDATA%\Programs\koi` (Start menu + desktop shortcut,
  start at login via HKCU Run `com.koi.koi`). Then 0.2.1 showed "Koi 0.2.0 is installed. Update to
  Koi 0.2.1? ..." → Yes → closed, updated and relaunched Koi. Current version: **0.2.1**.
- Gotcha when testing from Claude Code: its shell is sandboxed, so `%APPDATA%\Koi` as seen from the
  shell is NOT what the installed app (launched by Windows/Explorer) writes to. Its logs and
  settings look frozen from the shell; check them via the tray's "Open log folder" instead.

## Stage 3 (in progress, Dec 4)
- User feedback: water looked cheap/pixelated; wants dark only (Night pond + "Deep glow" direction), deeper,
  glowier, more gradient; click-to-ripple on the desktop; dances too fast with fish overlapping; game
  needed more depth and a way to pick the 2nd monitor.
- `water.js` (root): WebGL full-res water shared by game (now) and pond (next): 3-colour depth gradient,
  Voronoi light net + halos, refraction, plankton, fish halos, glowing ripples, fireflies, moon pool.
  `previews/koi-preview.html` (built by `node previews/bundle.js`) has dark presets + sliders; **waiting for
  the user's tuned values** before putting it into the pond.
- Feeding Frenzy rewritten (v0.3.0): 7 zones (Lily Pond → Abyss), 3 levels each, bosses (Old Pike, Snapping
  Turtle, Lake Lord, Reef Shark, Great White, Kraken, Leviathan) with circle/aim/charge/tired/bite, dive
  transition (zoom out 4x + water blend), schools/combos, power-ups (speed/shield/magnet), continue from
  deepest zone. `species.js` holds the cast; `fish.js` takes species defs. Dev: `game.html#gallery`,
  `#zone=6&boss`; `electron tools/capture.js "<page#hash>" out.png` renders offscreen (no GPU-less Edge).
- Tray "Feeding Frenzy screen" now lists each monitor by number/size + All screens.
- Dec 5: water approved after 6 preview rounds and built into the pond (v0.4.0, installed):
  themes = Moonlit depths / Bioluminescent / Twilight (user's slider values, depth 4.5); Day track and
  Location removed (user is dark-mode only). Plankton = particle field pushed by fish flow + tail wash,
  glows only when stirred. Ripples = thin ring packets (kinds drop/small/medium/flick/splash) from
  insects, pad drips, fish flicks, cursor stops, feeding, dance hits and desktop clicks. Lily pads =
  pixel art drawn as GPU sprites (smooth motion, soft shadow), breeze + ripple push + fish nudges.
- Click ripples: desktop.js watchClicks (PowerShell, GetAsyncKeyState every 25 ms, root window class
  Progman/WorkerW), ~0.5% of one core; stopped while asleep. Tray toggle.
- Dances: half-beat pace, moves every 32 beats, stages sized to fish, big fish outer slots, separation.
- Measured v0.4.0 calm on 3200x1080: ~2.0% of PC (24% of one core).
- Gotcha: WebGL textures that are never uploaded sample as opaque black; water.js now inits all to 1x1 clear.

## Performance notes (measured, 12-core PC, 3200x1080 virtual desktop)
- Cost is almost all Chromium presenting the full-screen window: ~0.1% of the PC per fps.
  20 fps ≈ 2.2%, 30 fps ≈ 3.3%. Tried and rejected: disable-direct-composition,
  disable-gpu-compositing, use-angle=gl, smooth vs pixelated scaling (no gain).
- Plain rAF with frame skipping is right. A timer that arms one rAF per frame was 3x WORSE
  (the GPU process re-arms its vsync wait each time). Bare setTimeout judders.
- `willReadFrequently: true` (CPU canvas) measured slightly cheaper than the GPU canvas.
- Caustics: 48 pre-rendered frames over a 9 s loop, no sliding offsets (offsets move in whole
  3-point steps and looked like stutter).

## Not verified yet
- Lock-screen CPU near 0% (sleep code is in place; not tested by locking the PC).
- 150% display scaling (this PC runs 100%).

## Dev
- Benchmark/test helpers used this session lived in the scratchpad: per-process CPU over 20 s
  via `Get-Process electron` TotalProcessorTime deltas; `--snapshot` for each dance.
- `KOI_FLAGS="switch=value ..."` env var appends Chromium switches (dev only).
