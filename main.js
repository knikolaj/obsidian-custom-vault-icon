"use strict";
const { Plugin, PluginSettingTab, Setting, Notice } = require("obsidian");

// --- helpers -----------------------------------------------------------------

function hashHue(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(255 * x).toString(16).padStart(2, "0");
  return "#" + to(f(0)) + to(f(8)) + to(f(4));
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Auto icon: a letter/text on a colored tile, or an emoji on transparent.
function autoIconDataURL({ text, bg, emoji }) {
  const S = 64;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d");
  if (emoji) {
    x.font = '52px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  } else {
    x.fillStyle = bg;
    roundRect(x, 2, 2, S - 4, S - 4, 14);
    x.fill();
    x.fillStyle = "#ffffff";
    const len = [...text].length;
    x.font = "bold " + (len >= 2 ? 30 : 38) + 'px "Segoe UI", system-ui, sans-serif';
  }
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, S / 2, S / 2 + 2);
  return c.toDataURL("image/png");
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("could not decode image"));
    im.src = src;
  });
}

function readFileAsDataURL(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error("could not read file"));
    r.readAsDataURL(file);
  });
}

// Fraction of extra padding added around the trimmed subject (per side).
// 0 = subject fills the square edge-to-edge on its longer axis.
const ICON_PADDING = 0.0;
const ICON_SIZE = 256;

// Take any image file -> trim transparent margins, center on a square, scale.
async function fileToIconDataURL(file) {
  const src = await readFileAsDataURL(file);
  const img = await loadImage(src);
  const nw = img.naturalWidth, nh = img.naturalHeight;
  const nc = document.createElement("canvas");
  nc.width = nw; nc.height = nh;
  const nx = nc.getContext("2d");
  nx.drawImage(img, 0, 0);

  // Find the bounding box of non-transparent pixels.
  let minX = nw, minY = nh, maxX = -1, maxY = -1;
  try {
    const { data } = nx.getImageData(0, 0, nw, nh);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        if (data[(y * nw + x) * 4 + 3] > 16) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
  } catch (e) { /* CORS-tainted or opaque image: fall back to full frame */ }
  if (maxX < 0) { minX = 0; minY = 0; maxX = nw - 1; maxY = nh - 1; }

  const cw = maxX - minX + 1, ch = maxY - minY + 1;
  const side = Math.max(cw, ch);
  const full = Math.round(side * (1 + 2 * ICON_PADDING));
  const scale = ICON_SIZE / full;
  const dw = cw * scale, dh = ch * scale;

  const out = document.createElement("canvas");
  out.width = out.height = ICON_SIZE;
  const ox = out.getContext("2d");
  ox.imageSmoothingEnabled = true;
  ox.imageSmoothingQuality = "high";
  ox.drawImage(nc, minX, minY, cw, ch, (ICON_SIZE - dw) / 2, (ICON_SIZE - dh) / 2, dw, dh);
  return out.toDataURL("image/png");
}

function getElectron() {
  try { return require("electron"); } catch (e) { return null; }
}

function getRemote() {
  const e = getElectron();
  if (!e) return null;
  let remote = e.remote;
  if (!remote) { try { remote = require("@electron/remote"); } catch (_) {} }
  return remote || null;
}

function getWindow() {
  const remote = getRemote();
  return remote && remote.getCurrentWindow ? remote.getCurrentWindow() : null;
}

function windowTitle(win) {
  try { return win.getTitle() || ""; } catch (_) { return ""; }
}

// --- plugin ------------------------------------------------------------------

const DEFAULTS = { source: "auto", mode: "letter", text: "", color: "", customImage: "" };

class VaultTaskbarIcon extends Plugin {
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new VaultTaskbarIconSettingTab(this.app, this));
    this.addCommand({
      id: "reapply",
      name: "Reapply taskbar icon",
      callback: () => this.apply(true),
    });
    this.registerWindowHook();
    this.app.workspace.onLayoutReady(() => window.setTimeout(() => this.apply(false), 400));
  }

  onunload() {
    if (this._remoteApp && this._winCreated) {
      try { this._remoteApp.removeListener("browser-window-created", this._winCreated); } catch (_) {}
    }
  }

  // Obsidian opens extra windows (e.g. Settings) in the same Electron process,
  // which also hosts other vaults' windows. Catch newly created windows and
  // icon only the ones whose title belongs to THIS vault.
  registerWindowHook() {
    const remote = getRemote();
    if (!remote || !remote.app) return;
    this._remoteApp = remote.app;
    this._winCreated = (event, win) => {
      const name = this.app.vault.getName();
      let done = false;
      const applyIfMine = () => {
        if (done) return;
        if (windowTitle(win).includes(name)) {
          done = true;
          try { this.applyToWindow(win); } catch (e) { console.error("Custom Vault Icon", e); }
        }
      };
      try { win.once("page-title-updated", () => window.setTimeout(applyIfMine, 50)); } catch (_) {}
      window.setTimeout(applyIfMine, 350);
    };
    try { this._remoteApp.on("browser-window-created", this._winCreated); } catch (_) {}
  }

  async loadSettings() {
    const vault = this.app.vault.getName();
    const def = Object.assign({}, DEFAULTS, { color: hslHex(hashHue(vault), 65, 50) });
    this.settings = Object.assign({}, def, await this.loadData());
    if (!this.settings.color) this.settings.color = hslHex(hashHue(vault), 65, 50);
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  currentIconDataURL() {
    if (this.settings.source === "custom" && this.settings.customImage) {
      return this.settings.customImage;
    }
    const vault = this.app.vault.getName();
    const emoji = this.settings.mode === "emoji";
    const text = this.settings.text || vault.charAt(0).toUpperCase();
    return autoIconDataURL({ text, bg: this.settings.color, emoji });
  }

  appId(win) {
    let suffix = "";
    try { if (win && win.id != null) suffix = "." + win.id; } catch (_) {}
    return "obsidian.vaulticon." + this.app.vault.getName().replace(/[^a-zA-Z0-9._-]/g, "_") + suffix;
  }

  // All windows in this Electron process whose title belongs to this vault.
  vaultWindows() {
    const remote = getRemote();
    if (!remote || !remote.BrowserWindow) return [];
    const name = this.app.vault.getName();
    const all = remote.BrowserWindow.getAllWindows();
    // Precise match "<vault> - Obsidian" first; fall back to bare vault name.
    let matched = all.filter((w) => windowTitle(w).includes(name + " - Obsidian"));
    if (!matched.length) matched = all.filter((w) => windowTitle(w).includes(name));
    return matched;
  }

  applyToWindow(win) {
    const e = getElectron();
    const img = e.nativeImage.createFromDataURL(this.currentIconDataURL());
    win.setIcon(img);
    // A UNIQUE AppUserModelID per window: Windows then resolves each taskbar
    // button's icon from that window's own icon. A custom AUMID shared between
    // two windows makes the second button render blank.
    win.setAppDetails({ appId: this.appId(win) });
    // Recreate the taskbar button so the new AUMID + icon take effect.
    win.setSkipTaskbar(true);
    win.setSkipTaskbar(false);
  }

  apply(notify) {
    let targets = this.vaultWindows();
    if (!targets.length) {
      const cur = getWindow();
      targets = cur ? [cur] : [];
    }
    if (!targets.length) {
      if (notify) new Notice("Custom Vault Icon: could not access the Electron window (desktop only).");
      return;
    }
    try {
      targets.forEach((w) => this.applyToWindow(w));
      if (notify) new Notice("Custom Vault Icon: applied to " + targets.length + " window(s).");
    } catch (err) {
      if (notify) new Notice("Custom Vault Icon: error — " + err.message);
      console.error("Custom Vault Icon", err);
    }
  }
}

class VaultTaskbarIconSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h3", { text: "Custom Vault Icon" });
    containerEl.createEl("p", {
      text: "Gives this vault its own icon in the taskbar/tray and Alt-Tab. Updates live.",
    });

    new Setting(containerEl)
      .setName("Icon source")
      .setDesc("Auto-generate a letter/emoji, or use your own image.")
      .addDropdown((d) =>
        d
          .addOption("auto", "Auto (letter/emoji)")
          .addOption("custom", "Custom image")
          .setValue(this.plugin.settings.source)
          .onChange(async (v) => {
            this.plugin.settings.source = v;
            await this.plugin.saveSettings();
            this.plugin.apply(false);
            this.display();
          })
      );

    if (this.plugin.settings.source === "custom") {
      this.renderCustom(containerEl);
    } else {
      this.renderAuto(containerEl);
    }

    new Setting(containerEl).addButton((b) =>
      b.setButtonText("Apply now").setCta().onClick(() => this.plugin.apply(true))
    );
  }

  renderAuto(containerEl) {
    new Setting(containerEl)
      .setName("Type")
      .setDesc("A letter/text on a colored tile, or an emoji.")
      .addDropdown((d) =>
        d
          .addOption("letter", "Letter / text")
          .addOption("emoji", "Emoji")
          .setValue(this.plugin.settings.mode)
          .onChange(async (v) => {
            this.plugin.settings.mode = v;
            await this.plugin.saveSettings();
            this.plugin.apply(false);
          })
      );

    new Setting(containerEl)
      .setName("Text / emoji")
      .setDesc("What to draw. Empty = first letter of the vault name.")
      .addText((t) =>
        t
          .setPlaceholder(this.app.vault.getName().charAt(0).toUpperCase())
          .setValue(this.plugin.settings.text)
          .onChange(async (v) => {
            this.plugin.settings.text = v;
            await this.plugin.saveSettings();
            this.plugin.apply(false);
          })
      );

    new Setting(containerEl)
      .setName("Background color")
      .setDesc("Used for the letter tile. Ignored for emoji.")
      .addColorPicker((c) =>
        c.setValue(this.plugin.settings.color).onChange(async (v) => {
          this.plugin.settings.color = v;
          await this.plugin.saveSettings();
          this.plugin.apply(false);
        })
      );
  }

  renderCustom(containerEl) {
    const setting = new Setting(containerEl)
      .setName("Custom icon")
      .setDesc("A transparent PNG works best. Margins are trimmed, then it's centered and scaled to 256px.");

    // Live preview of the current custom image.
    if (this.plugin.settings.customImage) {
      const img = setting.controlEl.createEl("img", { attr: { src: this.plugin.settings.customImage } });
      img.style.width = "40px";
      img.style.height = "40px";
      img.style.objectFit = "contain";
      img.style.marginRight = "8px";
    }

    // Hidden file input, triggered by the button.
    const input = setting.controlEl.createEl("input", {
      attr: { type: "file", accept: "image/*" },
    });
    input.style.display = "none";
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const url = await fileToIconDataURL(file);
        this.plugin.settings.customImage = url;
        await this.plugin.saveSettings();
        this.plugin.apply(true);
        this.display();
      } catch (err) {
        new Notice("Custom Vault Icon: upload failed — " + err.message);
      } finally {
        input.value = "";
      }
    });

    setting.addButton((b) =>
      b
        .setButtonText(this.plugin.settings.customImage ? "Replace…" : "Choose file…")
        .onClick(() => input.click())
    );

    if (this.plugin.settings.customImage) {
      setting.addButton((b) =>
        b.setButtonText("Clear").setWarning().onClick(async () => {
          this.plugin.settings.customImage = "";
          await this.plugin.saveSettings();
          this.plugin.apply(false);
          this.display();
        })
      );
    }
  }
}

module.exports = VaultTaskbarIcon;
