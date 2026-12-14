# 360 Performance: telemetry protocol

360 Companion shows live performance for the running game: FPS, frame time, 1% and 0.1% lows, percentiles and stutters. It also runs benchmarks with CSV export and has a floating FPS window on PC.

This document describes what is measured, how it is read from the console, and the versioned binary block proposed for a future native plugin.

## 1. Source of the data (protocol v1: XenonFPS)

The measurement inside the console comes from **XenonFPS** by Pooka ([pookatv/XenonFPS](https://github.com/pookatv/XenonFPS), MIT). It is a DashLaunch plugin that hooks `VdSwap`, the kernel call that presents each frame, and draws an overlay on the TV.

- The app does not bundle it. When the user asks, the app downloads release 3.00 from GitHub and checks it against a pinned SHA-256 (`58a836b6…4b64`). It then copies it to `Hdd1:\XenonFPS.xex` and adds it to the first free `plugin` slot in `launch.ini`, keeping a backup of the previous file.
- XenonFPS only patches kernel **2.0.17559**. On any other kernel it writes `patch = 0xBAD` and does nothing; the app shows "kernel not supported".
- It starts about 15 seconds after boot.

### 1.1 Transport

The only transport is **xbdm** (TCP 730), through the `xbdm.js` module that the app already uses:

| Command | Use |
|---|---|
| `modules` | find `XenonFPS.xex` and its `base`/`size` |
| `getmem addr=0x… length=0x…` | read memory; the `202- memory data follows` response, then hex lines, then `.`. Unreadable bytes (`??`) are kept as unreadable, not dropped |

No full memory scans run every second. The module image (≈0x11000 bytes) is read **only when attaching** (every 5 s until found). After that, each 500 ms tick reads 92 bytes of `g_diag`, the 4-byte ring index and the new ring entries only.

### 1.2 `g_diag` block (23 big-endian DWORDs)

Located by its magic plus consistency checks on the remaining fields. A loose `0xD1A60100` in the code section is not enough:

| # | Field | Meaning |
|---|---|---|
| 0 | magic | `0xD1A60100` |
| 1 | state | internal state |
| 2 | patch | `3` = hook installed, `0xBAD` = unsupported kernel |
| 3–4 | hookAddr, tramp | hook addresses |
| 5 | frames | `VdSwap` counter (always counts, even with the overlay hidden) |
| 6 | fps | integer FPS, recomputed every 0.5 s |
| 7–10 | cmdVa, cmdPhys, builds, version | GPU stream / version |
| 11 | enabled | overlay visible (1) or hidden (0) |
| 12–16 | toggles, pads, runs, streamLen, corner | controls and position |
| 17 | mode | 0 FPS · 1 FPS + frame time · 2 statistics · 3 sensors |
| 18–22 | modeSw, detMem, wstage, wbeat, smcN | diagnostics |

### 1.3 Frame-time ring

`g_ftRing[512]` (u32, timebase ticks at **49.875 MHz**) followed by `g_ftIdx`. XenonFPS **only writes it while the overlay is visible**, and resets it whenever the overlay is shown again. The app finds it by taking two snapshots of the image 700 ms apart and looking for an index whose increase tracks the increase in `frames`. It then reads only the new entries (`ms = ticks / 49875`) and discards anything above `FT_MAX_TICKS` (0.5 s).

### 1.4 Precision levels

| Level | When | What is available |
|---|---|---|
| `frame` | overlay visible, ring found | per-frame frame time, 1%/0.1% low, P95/P99/P99.9, deviation, stutters, CSV |
| `count` | overlay hidden | real FPS from the `frames` delta / elapsed time, history and average |

### 1.5 What each metric means

- Every metric counts **presented frames (`VdSwap`)**. It cannot tell repeated frames from new ones, and it is not the game engine's internal FPS.
- **1% / 0.1% low**: the mean frame rate over the slowest 1% / 0.1% of frames (`1000 / mean ms`).
- **Stutter**: a frame longer than twice the median **and** at least 8 ms above it. A 60/30 V-Sync alternation therefore does not count.
- **Long frame**: a frame over 50 ms.
- Temperatures come from JRPC2/OpenRPC (`xbdm.jrpc`) every 5 s. **CPU, GPU and RAM usage are not available**: XenonFPS only computes them inside its on-TV sensors panel and does not keep them in memory.

### 1.6 Event sent to the interface (`perf`)

```js
{ v: 1, status: 'active'|'missing'|'starting'|'kernel'|'noxbdm'|'offline'|'error',
  precision: 'frame'|'count', titleId, fps, overlay: { enabled, mode, modeName },
  live: summary(last ~2 s), session: summary(session), recent: [ms…], temps, bench }
```

`summary` is `src/core/perfstats.js#summarize` (frames, fpsAvg, ftAvg/min/max/median, low1, low01, p95, p99, p999, stddev, pacing, stutters, long). A new session starts when the TitleID changes.

## 2. Proposed protocol v2: native "C360" block

A native plugin (`360Performance.xex`) could publish its own block, avoiding heuristic discovery and the dependence on the overlay. **It is not built in this repository:** compiling an Xbox 360 module requires Microsoft's XDK, and that cannot be distributed or used here. The format is documented so that anyone who can build it can be read by the app without changing the transport.

All fields are big-endian, and the block is aligned to 128 bytes:

| Offset | Type | Field |
|---|---|---|
| 0x00 | u32 | magic `'C360'` (0x43333630) |
| 0x04 | u16 | protocol version (2) |
| 0x06 | u16 | header size |
| 0x08 | u32 | **seq** (seqlock: odd = being written) |
| 0x0C | u32 | flags (bit0 overlay, bit1 per-frame ring active) |
| 0x10 | u32 | TitleID |
| 0x14 | u32 | presented frames |
| 0x18 | u32 | timebase Hz |
| 0x1C | u32 | ring capacity N (power of two) |
| 0x20 | u32 | ring write index |
| 0x24 | u16×4 | temperatures CPU/GPU/eDRAM/board (°C × 256, 0 = unavailable) |
| 0x2C | u16×2 | CPU/GPU usage (‰, 0xFFFF = unavailable) |
| 0x30 | u32 | free RAM (KiB) |
| 0x80 | u32×N | ring of frame times in ticks |

**Reading:** read `seq`, then the header and the new entries, then `seq` again. If it is odd or has changed, retry (at most 3 times). The ring is always written, overlay or not. The app should look for `C360` first and fall back to XenonFPS (v1) when it is missing.

## 3. Credits

- XenonFPS: Pooka, MIT. The app only downloads it from its official repository, checks its hash and reads its memory; it is not redistributed or modified.
- xbdm, JRPC2 and OpenRPC: they belong to their respective authors and are not bundled.
