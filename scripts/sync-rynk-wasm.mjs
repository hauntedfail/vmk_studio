#!/usr/bin/env node
/**
 * Rebuild and sync the browser `rynk-wasm` client bundle from the authoritative
 * RMK/VMK Rynk crate into `src/vmk/rynk/wasm/` without modifying the firmware repo.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import url from "node:url";
import { execFileSync } from "node:child_process";

const __filename = url.fileURLToPath(import.meta.url);
const studioRoot = path.resolve(__filename, "../..");
const defaultSource = path.resolve(studioRoot, "../../rs/vmk/rynk/rynk-wasm");
const sourceDir = process.env.RYNK_WASM_DIR || defaultSource;
const outDir = path.join(studioRoot, "src/vmk/rynk/wasm");

async function main() {
  await fs.access(path.join(sourceDir, "Cargo.toml"));

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "vmk-rynk-wasm-"));
  const targetDir = path.join(tmpRoot, "target");
  const pkgDir = path.join(tmpRoot, "pkg");

  try {
    execFileSync(
      "wasm-pack",
      ["build", sourceDir, "--target", "web", "--out-dir", pkgDir, "--no-pack"],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          CARGO_TARGET_DIR: targetDir,
        },
      }
    );

    await fs.mkdir(outDir, { recursive: true });
    for (const file of [
      "rynk_wasm.js",
      "rynk_wasm.d.ts",
      "rynk_wasm_bg.wasm",
      "rynk_wasm_bg.wasm.d.ts",
    ]) {
      await fs.copyFile(path.join(pkgDir, file), path.join(outDir, file));
    }

    console.log(`Synced rynk-wasm from ${sourceDir} -> ${outDir}`);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
