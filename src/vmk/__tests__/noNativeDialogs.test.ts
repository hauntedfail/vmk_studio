import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = path.resolve(__dirname, "../..");
const NATIVE_DIALOG_RE = /\b(?:window\.)?(?:confirm|alert|prompt)\s*\(/;

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "wasm") continue;
      out.push(...collectSourceFiles(full));
    } else if (
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".test.tsx")
    ) {
      out.push(full);
    }
  }
  return out;
}

describe("WKWebView / Tauri dialog safety", () => {
  it("forbids native window.confirm/alert/prompt calls in production UI source", () => {
    const violations: string[] = [];
    for (const file of collectSourceFiles(SRC_ROOT)) {
      const lines = fs.readFileSync(file, "utf8").split("\n");
      lines.forEach((line, idx) => {
        if (NATIVE_DIALOG_RE.test(line)) {
          violations.push(
            `${path.relative(SRC_ROOT, file)}:${idx + 1}: ${line.trim()}`
          );
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
