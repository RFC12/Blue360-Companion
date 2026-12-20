<p align="center"><img src="docs/assets/banner.png" alt="360 Companion on PC, tablet and phone" width="100%"></p>

<h1 align="center">360 Companion</h1>
<p align="center"><b>Your Xbox 360, connected to you.</b><br>Manage, customize and enjoy your Xbox 360 RGH/JTAG from Windows, Android phones and tablets.</p>

<p align="center">
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="https://img.shields.io/github/v/release/RFC12/Blue360-Companion?label=version&style=flat-square&color=107c10" alt="Latest version"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/releases"><img src="https://img.shields.io/github/downloads/RFC12/Blue360-Companion/total?label=downloads&style=flat-square&color=2f8f0c" alt="Downloads"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml"><img src="https://github.com/RFC12/Blue360-Companion/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/license-MIT-5dc21e?style=flat-square" alt="MIT">
  <a href="https://www.patreon.com/c/OWLG"><img src="https://img.shields.io/badge/Patreon-Support-f96854?style=flat-square&logo=patreon&logoColor=white" alt="Support on Patreon"></a>
</p>

<p align="center">
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="docs/assets/download-windows.en.svg" alt="Download for Windows" height="52"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="docs/assets/download-portable.en.svg" alt="Portable version" height="52"></a>
  <a href="https://github.com/RFC12/Blue360-Companion/releases/latest"><img src="docs/assets/download-android.en.svg" alt="Download for Android" height="52"></a>
</p>

<p align="center"><a href="README.md">Español</a> · <a href="https://rfc12.github.io/Blue360-Companion/">Website</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="ROADMAP.md">Roadmap</a> · <a href="docs/FAQ.md">FAQ</a></p>

> 360 Companion is a project by **[RFC12](https://github.com/RFC12)**. If it helps you, you can support it on **[Patreon](https://www.patreon.com/c/OWLG)**. The app is available in Spanish, English, Portuguese and French.

## What it does

- **Games.** Scans the console and shows your games with covers and official names (XboxUnity, by TitleID): grid, mosaic, list and 3D carousel, search and filters (XEX, GOD, Arcade, homebrew).
- **Launch and switch games** with one tap, even from inside another game. Uses `xbdm.xex` (port 730) and, for GOD/Arcade and in-game switching, an RPC plugin (JRPC2 or [OpenRPC](https://github.com/rovyn-win/OpenRPC), which the app can install). The app learns which method works for each kind of switch.
- **Games in Aurora.** Finds the games Aurora is not showing and why (outside its scan paths, too deep, hidden by a stray `default.xex`, not scanned yet), removes entries pointing at missing files, detects **duplicates** (same entry twice or the same game in two folders; the extra copy is moved to `Hdd1/360Companion/Duplicados`, never deleted) and manages scan paths and depth. It fixes itself on connect; changes to Aurora's database are written, with a backup, the next time a game is running (Aurora keeps its database open while on screen).
- **Title updates that really apply.** See which TUs Aurora has, which one is active, and turn them on or off: the file is placed where the console loads it, so it works whether the game starts from Aurora or from the app.
- **Live achievements**, profile and gamerscore (read-only).
- **360 Performance.** Live FPS, frame time, 1% and 0.1% lows, stutters and benchmarks, measured on the console by [XenonFPS](https://github.com/pookatv/XenonFPS).
- **Xenia patches** checked against your exact game version (same module hash as Xenia). Play with patches from the start, or turn **individual patches on and off while playing**; patches that write to the same bytes are flagged as incompatible, and FPS-type patches are only changed at start (changing them live can freeze some games).
- **Aurora covers**, variants, your own images and frame designs (17 styles), written in Aurora's own format with backups. Custom covers are read back from Aurora, also on Android tablets.
- **Notifications and layouts.** Animated preview of DashLaunch notification plugins before applying them, import your own plugins and Aurora `.cfljson` layouts.
- **Real-time PC ↔ phone link** on the local network (QR or 6-digit code): independent, synced and mirror modes; each device shows its own name, type and icon.
- **Files, installer, store, DashLaunch, Blue360**, console mode for the controller, in-app updates.

## Requirements

| | |
|---|---|
| Console | Xbox 360 RGH or JTAG, Aurora with its FTP server on, DashLaunch |
| Launching games and FPS | `xbdm.xex` in DashLaunch; for GOD, Arcade and switching games, JRPC2 or OpenRPC too |
| PC | Windows 10 or 11 (64-bit) |
| Phone or tablet | Android 7 or newer, 64-bit (arm64) |
| Network | Console and PC/phone on the same home network |

## Install

**Windows:** download `360-Companion-Setup-x.y.z.exe` (or the portable `.exe`) from [Releases](https://github.com/RFC12/Blue360-Companion/releases/latest). SmartScreen may warn because the installer is not code-signed: *More info › Run anyway*. Verify with `SHA256SUMS.txt`. On the console, enable Aurora's FTP server, open the app, pick your console and type the FTP password.

**Android:** download `360-Companion-x.y.z.apk` from Releases on the phone, open it and allow installs from that source. The FTP password is stored encrypted with an Android Keystore key.

## Safety

- The app only talks to your console on the local network, and to GitHub and XboxUnity for downloads, names and covers.
- Every file it replaces or deletes is backed up first (with its SHA-256). It never touches the NAND, the KeyVault or anything outside the console's drives.
- The Xbox 360 FTP server has no encryption: use it on your home network only. Install only copies of games you own.

More: [SECURITY.md](SECURITY.md) · [PRIVACY.md](PRIVACY.md) · [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Blue360 (sebastian09781, MIT) and BT360 (Tupapa2712); XboxUnity; Xenia Canary game patches and their authors; XenonFPS (Pooka, MIT); StonedModder's Aurora trainer pack; Catppuccin for Aurora, aurora-skins, AuroraScripts, AuroraLocalCoopFilters, Orbit; libmspack LZX (LGPL-2.1, `src/core/lzx.js`); iso2god-rs (Ilia Pozdnyakov, MIT, ISO → GOD; `data/god-empty-live.bin`); node-unrar-js (MIT, RARLAB UnRAR in WebAssembly); basic-ftp, fflate, hash-wasm, smol-toml, sql.js, Electron, Capacitor and the Selawik font. Community notification plugins and layouts keep their authors' credits (`data/packs/CREDITOS.md`).

Independent project, not affiliated with Microsoft. Xbox and Xbox 360 are trademarks of Microsoft.
