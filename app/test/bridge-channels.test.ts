// The desktop bridge and the main process agree on their channels (#4511).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const SRC = join(import.meta.dirname, "..", "src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

describe("the desktop bridge's channels", () => {
  test("every channel the desktop bridge wires has a handler in the main process, and the bridge declares none that no bridge wires", () => {
    const handled = new Set<string>();
    const walk = (path: string): string[] => (statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => walk(join(path, name))) : [path]);
    for (const file of walk(SRC).filter((path) => path.endsWith(".ts"))) for (const [, channel] of readFileSync(file, "utf8").matchAll(/\.(?:handle|on)\("([^"]+)"/g)) handled.add(channel ?? "");
    const preload = read("preload.cjs");
    const wired = [...preload.matchAll(/ipcRenderer\.(?:invoke|send)\("([^"]+)"/g)].map(([, channel]) => channel ?? "");
    assert.deepEqual(wired.filter((channel) => !handled.has(channel)), []);
    // The channels the old runtime's removal plans went through, which nothing handled any more.
    const bridge = read("vue/bridge.d.ts");
    for (const gone of ["direJournal", "planifier", "desinstaller"]) {
      assert.doesNotMatch(bridge, new RegExp(`\\b${gone}\\??\\(`));
      assert.doesNotMatch(preload, new RegExp(`\\b${gone}:`));
    }
  });
});
