# VMK Studio Design System

## Core Principles

1. **Never offer editable live state before connection.**
   When no keyboard is connected, the **Keymap** tab must show a focused guided setup and connection view (`LiveKeymapGuide`), never an editable keylayout canvas. A user must never be able to customize keys while disconnected and risk losing those edits upon connecting.
2. **Keep hardware modes strictly orthogonal.**
   - **Live Keymap Editing** (`Keymap` tab): requires a live ZMK Studio or Rynk RPC session with the left (main) half over USB or Bluetooth.
   - **USB Bootloader Flashing** (`Build & Flash` tab): operates offline over `/Volumes/XIAO-BOOT` without a live RPC session, and supports both Left and Right halves with central-marker cross-flash guards.
   - Never label dismissing a live RPC dialog as "Continue Offline", and never display an unrelated global `Connect` button on non-Keymap tabs.
3. **Surface deterministic hardware state.**
   `Build & Flash` always compares each half's latest completed flash receipt (`~/.local/share/toucan2/backups/vmk-flashes/flash-{left,right}-*.json`) against the built UF2 SHA-256 so users see `Up to date` vs `Update available` before acting.
4. **Use human-first labels.**
   Primary titles and confirmation dialogs use clear hardware names (`Left Half`, `Right Half`) with concise functional subtitles rather than internal firmware transport jargon (`Central + Studio`, `Peripheral + Trackpad`).
5. **In-app dialogs only.**
   Never call `window.confirm`, `window.alert`, or `window.prompt` (broken in Tauri WKWebView); use `ConfirmDialog` and `PromptDialog`.

## Palette & Surfaces

- **Light theme:** `#fafafc` background, `#ffffff` surface, `#f1f1f5` recess, `#18181b` ink.
- **Dark theme:** `#0a0a0b` background, `#141416` surface, `#0e0e10` recess, `#f4f4f5` ink.
- **Accent:** `#fc4c01` reserved strictly for the single primary action per view and active tab highlight.
- **Status indicators:** `#30d158` for verified/connected/up-to-date states; red reserved for destructive or cross-flash warnings.

## Typography

Self-hosted fonts loaded in `src/main.tsx`:
- Latin UI sans: `Inter Variable` (`@fontsource-variable/inter`)
- Japanese UI sans: `IBM Plex Sans JP` (`@fontsource/ibm-plex-sans-jp`)
- Monospace (hashes, file paths, logs): `JetBrains Mono Variable` (`@fontsource-variable/jetbrains-mono`)
