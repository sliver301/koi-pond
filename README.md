# Koi

A koi pond that replaces your Windows wallpaper. Pixel-art koi swim through smooth, glowing
water, react to your cursor and your clicks, and dance to whatever music your PC is playing.
There's also an arcade mode, **Feeding Frenzy**: eat your way from a lily pond down to the
abyss. It lives in the notification area (no taskbar button) and stays light on CPU and battery.

![Koi on a two-monitor desktop](docs/pond.png)

> **Credit:** Koi was built from the *Build your own Koi* prompt by
> **Karim Eltalawi** ([@karimeltalawii on Instagram](https://www.instagram.com/karimeltalawii)).
> Go follow him for the original idea.

## Download

Get the latest `Koi-Setup-<version>.exe` from the
[Releases page](https://github.com/sliver301/koi-pond/releases/latest). Windows 10 or 11, x64.

| Feeding Frenzy: the Kraken | The cast |
| --- | --- |
| ![Kraken boss fight](docs/frenzy-kraken.png) | ![Every creature and boss](docs/frenzy-creatures.png) |

## Install

1. Run `Koi-Setup-<version>.exe`. It installs just for you (no admin needed), adds Start
   menu and desktop shortcuts, and starts Koi.
2. **Windows SmartScreen** will warn the first time, because the app isn't code-signed. Click
   **More info**, then **Run anyway**.
3. Find Koi in the notification area (the little koi icon by the clock; it may be hidden under
   the **^** arrow). Right-click it for every setting.

**Updating:** run a newer `Koi-Setup` file. It asks "Koi X is installed. Update to Y?", closes
Koi, updates it, keeps your settings (`%APPDATA%\Koi`) and starts it again.

**Uninstalling:** Windows Settings → Apps → Installed apps → Koi → Uninstall.

## The tray menu

| Item | What it does |
| --- | --- |
| Music status | listening / quiet / off / can't hear the PC (with a retry) |
| Dance to my music | the fish dance when music plays (on by default) |
| Demo dance | dances to a built-in 120 BPM beat, no music needed |
| Play / Stop Feeding Frenzy | the arcade game: 7 zones, bosses, power-ups; **ESC** quits, **M** mutes |
| Feeding Frenzy screen | Screen 1 (main), Screen 2, … by size, or All screens |
| Feed the fish | drops pellets that sink slowly |
| How many fish | 6, 10, 16 or 24; new fish swim in from the edge, extra ones swim away |
| Pufferfish | on/off |
| Pond theme | Moonlit depths, Bioluminescent, Twilight (all dark) |
| Ripples when I click the desktop | a splash where you click empty desktop; nearby fish dart away |
| Smoothness | Light (20 fps when calm, ~2% CPU) or Smooth (30 fps always, ~3% CPU) |
| Battery saver | on battery (default), always, never |
| Start at login | on by default for the installed app |

## How it works

- **Wallpaper window:** one frameless window across every monitor, attached behind the desktop
  icons with the WorkerW method (on Windows 11 24H2+ it parents to `Progman`). If that fails it
  falls back to a full-screen window kept at the bottom. The tray shows which one is in use.
- **Music:** Electron's screen-capture API with Windows loopback audio. Only the audio feeds an
  analyser; nothing is recorded or saved. A beat clock locks onto tempo and phase from bass
  hits and spectral flux, with 5 seconds of grace through quiet parts.
- **Water:** WebGL at full resolution (water.js): a three-colour depth gradient, a moving light net,
  ring-packet ripples from insects, drips, fish and clicks, plankton that glows only where fish stir
  it, and pixel-art lily pads that drift, bob and get pushed by ripples. Fish stay pixel art.
- **Dances:** Ring, Heart, Wave, Conga, Flower, March, Twins, Spiral, Starburst, Scatter, at a calm
  half-beat pace, sized so fish keep a body length apart. The move changes every 32 beats from a shuffled list. With 2+ monitors, moves alternate between
  mirrored on every screen and gathered on one screen, never centred on the bezel.
- **Performance:** frames are paced on the display refresh at 20 or 30 fps (15/20 on battery).
  Everything sleeps when the screen is locked, the PC is idle for 10 minutes (unless music is
  playing), or the PC suspends. CPU use is logged to `%APPDATA%\Koi\cpu-log.txt` every minute.
  A watchdog reloads the page if it stops drawing for 20 seconds.

## Files

| File | Role |
| --- | --- |
| `main.js` | main process: windows, tray, settings, music permission, power, watchdog, CPU log |
| `desktop.js` | Win32 helpers through PowerShell (WorkerW attach, send-to-bottom, Windows location) |
| `preload.js` | the only bridge to the pages, with allow-listed channels |
| `index.html`, `pond.js` | the wallpaper page: fish brains, feeding, cursor, dances |
| `scene.js` | screen layout helpers and lily pad placement (the old pixel water lives here unused) |
| `fish.js` | the 14 varieties, spine-chain bodies, cached sprites, the pufferfish |
| `music.js` | loopback listening, onset detection, the beat clock, the demo beat |
| `water.js` | the WebGL water, ripples, plankton, lily pads (shared by the pond and the game) |
| `species.js` | every Feeding Frenzy creature and boss |
| `game.html`, `game.js` | Feeding Frenzy |
| `chip.js` | the 8-bit soundtrack and sound effects |
| `build/installer.nsh` | the "update to Y?" prompt in the installer |
| `tools/` | icon generator, headless screenshot helper |

## Developing

```powershell
npm install
npm start
```

Build the installer (into `dist\`):

```powershell
npm run dist
```

Use `npm run dist:arm64` for ARM laptops. To ship an update, bump `version` in
`package.json`, rebuild, and run the new installer.

Dev commands go to the running copy (the second instance forwards them):

```powershell
.\node_modules\electron\dist\electron.exe . --cmd=demo:on
```

Commands: `--cmd=demo:on|off`, `--cmd=move:heart` (lock one dance; `--cmd=move:` unlocks),
`--cmd=game` / `--cmd=game:off`, `--cmd=feed`, `--cmd=fish:24`, `--cmd=theme:night`,
`--cmd=day:off|tint|auto`, `--cmd=time:2026-12-03T18:00` (preview the Day track; `time:now`
resets), `--cmd=fps:30`, `--cmd=reattach`, `--snapshot=C:\path.png`, `--showcase=C:\path.png`.
