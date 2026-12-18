Read README.md first.

# Custom Vault Icon — rules for agents

Publishing: public on GitHub (`knikolaj/obsidian-custom-vault-icon`). README, commit messages,
issues, docs and code comments are in English. Installed through BRAT; not submitted to the
community catalog.

## Constraints

- One hand-written `main.js` (CommonJS), no build step, no npm dependencies.
- The plugin id stays `custom-vault-icon`: changing it would orphan the installed folder and its
  `data.json`. The repository was renamed to `obsidian-custom-vault-icon` on 2026-12-18 (repos of
  NJ's Obsidian plugins start with `obsidian-`); GitHub redirects the old name.
- Built for Windows; desktop only. Every Obsidian window of every vault shares one Electron
  process: match windows to this vault by title and leave other vaults' windows alone.

## Gotchas

- The taskbar icon follows the window's AppUserModelID, not the window icon. Per window:
  `setIcon`, then `setAppDetails({ appId })` with an appId unique per window (a shared one makes the
  second window's taskbar button blank), then `setSkipTaskbar(true)` / `(false)` to recreate the
  button.
- The Settings window is a separate window too (`browser-window-created`).

## Release

Bump `version` in `manifest.json`, add it to `versions.json`, commit, push a tag equal to the
version. The workflow attaches `main.js` and `manifest.json` to the release (what BRAT installs).
