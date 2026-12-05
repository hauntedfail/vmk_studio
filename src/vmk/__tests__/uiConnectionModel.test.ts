import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), "utf8");

describe("UI connection clarity & pre-connect guardrails", () => {
  it("never renders an editable repo keymap on the disconnected Keymap tab", () => {
    const app = read("src/App.tsx");
    expect(app).not.toContain("VisualRepoKeymapEditor");
    expect(app).not.toContain("keymapSource");
    expect(app).toContain("LiveKeymapGuide");
    expect(app).toMatch(/activeTab === "keymap"[\s\S]*?\(backend \? \(/);
  });

  it("does not label the live connection dismissal as 'Continue Offline'", () => {
    const modal = read("src/ConnectModal.tsx");
    expect(modal).not.toContain("Continue Offline");
    expect(modal).toContain("Connect for Live Keymap");
    expect(modal).toContain("left (main) half");
  });

  it("does not show a disconnected global Connect button in AppHeader", () => {
    const header = read("src/AppHeader.tsx");
    expect(header).not.toContain("onOpenConnect");
    expect(header).toContain('connectedDeviceLabel && activeTab === "keymap"');
  });

  it("uses plain half names and surfaces hardware flash parity in BuildAndFlashView", () => {
    const view = read("src/vmk/components/BuildAndFlashView.tsx");
    expect(view).not.toContain("Central + Studio");
    expect(view).not.toContain("Peripheral + Trackpad");
    expect(view).toContain("lastFlash");
    expect(view).toContain("Up to date");
    expect(view).toContain("Update available");
  });
});
