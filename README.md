# Custom Vault Icon

Give each Obsidian vault its **own icon** in the Windows taskbar, tray, and Alt‑Tab
switcher — so you can tell multiple open vaults apart at a glance.

By default every Obsidian window shows the same icon. This plugin replaces the icon
for **this vault's** windows only, leaving your other vaults untouched.

![demo](docs/demo.png)

## Features

- **Custom image** — upload any PNG (transparent works best). Margins are trimmed and
  it's centered/scaled automatically.
- **Auto icon** — a letter/text on a colored tile, or an emoji. The tile color is
  derived from the vault name, so different vaults get different colors with zero setup.
- Covers **extra windows** (e.g. the Settings window opens as its own window) and any
  new window this vault opens.
- Leaves **other vaults** in the same Obsidian process alone.
- Survives restarts. Updates live from the settings tab.

## How it works

Obsidian is an Electron app. A window's taskbar button icon is driven by its
[AppUserModelID](https://learn.microsoft.com/windows/win32/shell/appids), not by the
window icon — which is why `setIcon` alone doesn't change the taskbar. The plugin gives
each of this vault's windows a distinct AppUserModelID and its own icon, then recreates
the taskbar button so Windows picks up the change. Windows are matched to the vault by
their title, so vaults sharing one Electron process stay independent.

> **Platform:** built for **Windows**. The plugin is desktop‑only and no‑ops where the
> Electron window APIs aren't available.

## Install (via BRAT)

1. Install the **BRAT** community plugin.
2. BRAT → *Add beta plugin* → `https://github.com/knikolaj/obsidian-custom-vault-icon`
3. Enable **Custom Vault Icon** in *Settings → Community plugins*.
4. Open its settings to pick an icon.

Or install manually: copy `manifest.json` and `main.js` into
`<vault>/.obsidian/plugins/custom-vault-icon/` and enable the plugin.

## Usage

*Settings → Custom Vault Icon*

- **Icon source: Custom image** → *Choose file…* → pick an image. Done.
- **Icon source: Auto** → choose *Letter/text* or *Emoji*, set the text and color.

The command **"Reapply taskbar icon"** re-applies on demand.

## Credits & license

Plugin code © 2026 knikolaj — released under the [MIT license](LICENSE).

Icons are **your own** — the plugin bundles none. If you use the
[Neocat](https://volpeon.ink/emojis/neocat/) emoji by Volpeon (as in the demo), note it
is licensed **CC BY‑NC‑SA 4.0**; keep to its terms.
