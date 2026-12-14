# Xenia patches: how they are checked and applied

360 Companion applies the patches from [xenia-canary/game-patches](https://github.com/xenia-canary/game-patches) (unlocked FPS, effects, filtering…) to a real RGH/JTAG console. Those patches were written for the Xenia emulator. Each one writes values to virtual addresses in a specific build of the game, so applying it to a different build would break the game. Because of that, the app never applies a patch without first proving that the copy is that exact version.

Everything described here was checked on a real console (kernel 17559, Aurora 0.7b.2, OpenRPC). The verification against real games is listed at the end.

## 1. The version: Xenia's module hash

Each `.patch.toml` file has a `hash` field: the "module hash" Xenia computes when it loads the executable (`UserModule::CalculateHash`). The app reproduces it:

1. It decrypts and decompresses the `.xex` (`src/core/xeximage.js`):
   - **AES-128**: the session key is the header's `aes_key` decrypted with the public retail key (the devkit key is the fallback); the data is decrypted in CBC mode with a zero IV.
   - **Compression**: none, basic (data blocks + zero runs) or normal (LZX). LZX is a port of libmspack's lzxd (`src/core/lzx.js`), checked against the SHA-1 of each block.
2. Code range: from the first to the last page descriptor of type *code*, multiplied by the heap page size (64 KB at 0x80000000–0x8FFFFFFF), exactly as Xenia does.
3. Before the hash, Xenia rewrites the imports: kernel thunks become `sc 2; blr; nop; nop` and kernel function records become `0xDEADC0DE`. The app does the same.
4. XXH3-64 of that range.

## 2. Checking from memory (GOD, Arcade, with updates)

When the game is running, the app reads its code from the console:

- It finds the executable with `modules`.
- It reads the **PE header in memory** to get the executable sections; this gives the same range as the XEX descriptors.
- It reads the code with `getmemex`. That is xbdm's binary read: 1024-byte blocks, each with a 2-byte little-endian header where bit 0x8000 marks unreadable memory. It runs at about 0.7 MB/s, against ~0.33 MB/s for `getmem` in hex.
- The console has already resolved the import thunks as `lis r11,hi / addi r11,r11,lo / mtctr r11 / bctr`, pointing into the kernel or xam. They are recognised by that shape and rewritten the way Xenia would.
- Bytes the app has written live are subtracted, so the hash is the one of the original game.

This gives the same hash as the file (checked: 260 of 260 thunks recognised in Bulletstorm, hash `D61EAED8BB6A1365` from memory and from the file). It works for any format, and also with an update installed, because memory already holds the updated code.

## 3. Applying

- **Live**: `setmem` at each patch address, with a read-back to confirm it. Before writing, the original bytes are saved so they can be undone (**Remove patches**). What was written is stored in the settings, so it is still recognised if the app is closed while the game is running. With **Always apply when this game starts**, the version is checked and the patches are applied every time the game is opened.
- **Copy**: a new `.xex` in the same folder, like the one `xextool -e u -c u` produces:
  - no encryption, in **basic** compression (if the original was LZX, the format info is rewritten in place with data blocks and zero runs);
  - RSA signature set to zero and **header_digest** recalculated, which is SHA-1 of `[security+8+info_size, header end)` followed by `[0, security+8)`. The console checks it even on RGH: without it, the copy does not start.
  - The "no compression" format (0) does not start on the console, even with a correct digest.
  - Per-page SHA-1s are not recalculated: the console does not check them (copies made with xextool and Mod XEX don't recalculate them either).

## 4. Measured on the real console

| Test | Result |
|---|---|
| Crysis 2 and Bulletstorm (folder, encrypted, basic compression): file hash | matches the `.patch.toml` |
| Assassin's Creed Rogue (LZX): image against the xextool copy | identical (41.6 MB) except the 1 byte changed by Mod XEX |
| Bulletstorm: hash from memory with and without the file | `D61EAED8BB6A1365`, the same as the patch |
| Bulletstorm "Unlock FPS" live | 30.0 → 35–44 FPS, no restart and no crash |
| Bulletstorm "Unlock FPS" copy (`default parches.xex`) | starts; patch present in memory; 40–44 FPS |
| Gears of War 2 (the user's copy) | a different version from Xenia's: the app warns and applies nothing |

## 5. Limits

- Only the versions Xenia's patches were made for. If your copy is another version (another region, a disc with a different build), the app says so.
- A patch for an updated version (TU) is applied live with the update installed. A copy is made from the base `.xex`; if an update is installed, the console applies it on top when the game starts.
- Unlocking FPS does not mean a steady 60: the game runs as fast as the console can render it. Patches that remove effects (blur, ambient occlusion) reduce the load and help keep the FPS more stable.
