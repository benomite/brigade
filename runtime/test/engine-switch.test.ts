// Every agent starts on the station's engine and falls back when its quota runs out (#5860), against fake engines and a fake clock.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claude } from "../src/engine/claude/claude.ts";
import type { Engine } from "../src/engine/index.ts";
import { engineSwitch } from "../src/engine/switch.ts";
import { announceInService, readInService } from "../src/update/in-service.ts";

// A fake engine: its stream says "out until <epoch ms>" when its quota is used up.
const fake = (id: string): Engine => ({ ...claude, id, name: id, readQuotaEnd: (stream: string) => { const found = /out until (\d+)/.exec(stream); return found === null ? null : Number(found[1]); } });
const A = fake("A"), B = fake("B");

function station(settings: { engine?: string; fallbackEngine?: string }, run: (it: { sw: ReturnType<typeof engineSwitch>; at: (ms: number) => void; file: string }) => void) {
  const dir = mkdtempSync(join(tmpdir(), "engine-switch-"));
  let clock = 1_000;
  try { const file = join(dir, "quota.json"); run({ sw: engineSwitch({ engines: [A, B], settings: () => settings, file, now: () => clock }), at: (ms) => { clock = ms; }, file }); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const id = (choice: ReturnType<ReturnType<typeof engineSwitch>["choose"]>) => ("waitUntil" in choice ? `wait ${choice.waitUntil}` : "blocked" in choice ? `blocked: ${choice.blocked}` : `${choice.engine.id}${choice.fallback ? " (fallback)" : ""}`);

test("a run that hits A's quota sends the next agents to B; once the quota's end has passed they start on A again", () => {
  station({ engine: "A", fallbackEngine: "B" }, ({ sw, at }) => {
    assert.equal(id(sw.choose()), "A");
    sw.observe("A", "out until 5000");
    assert.equal(id(sw.choose()), "B (fallback)");
    assert.deepEqual(sw.state(), { id: "B", fallback: true, until: 5000 });
    at(4999);
    assert.equal(id(sw.choose()), "B (fallback)");
    at(5000);
    assert.equal(id(sw.choose()), "A");
    assert.deepEqual(sw.state(), { id: "A", fallback: false, until: null });
  });
});

test("with no fallback, the kitchen waits until the quota's end and starts nothing on another engine", () => {
  station({ engine: "A" }, ({ sw, at }) => {
    sw.observe("A", "out until 5000");
    assert.equal(id(sw.choose()), "wait 5000");
    assert.deepEqual(sw.state(), { id: "A", fallback: false, until: 5000 });
    at(5000);
    assert.equal(id(sw.choose()), "A");
  });
});

test("a fallback that is the main engine is no fallback; when both are used up the kitchen waits for the first to return", () => {
  station({ engine: "A", fallbackEngine: "A" }, ({ sw }) => { sw.observe("A", "out until 5000"); assert.equal(id(sw.choose()), "wait 5000"); });
  station({ engine: "A", fallbackEngine: "B" }, ({ sw }) => { sw.observe("A", "out until 5000"); sw.observe("B", "out until 3000"); assert.equal(id(sw.choose()), "wait 3000"); });
});

test("a stream that never ran out, or ran out in the past, changes nothing; the quota's end survives a restart", () => {
  station({ engine: "A", fallbackEngine: "B" }, ({ sw, at, file }) => {
    sw.observe("A", "all fine");
    sw.observe("A", "out until 500");
    assert.equal(id(sw.choose()), "A");
    sw.observe("A", "out until 5000");
    const again = engineSwitch({ engines: [A, B], settings: () => ({ engine: "A", fallbackEngine: "B" }), file, now: () => 2_000 });
    assert.equal(id(again.choose()), "B (fallback)");
    at(6000);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).A, 5000);
  });
});

test("the station's state carries the engine cooking now, and reads back", () => {
  station({ engine: "A", fallbackEngine: "B" }, ({ sw }) => {
    sw.observe("A", "out until 5000");
    const dir = mkdtempSync(join(tmpdir(), "en-service-"));
    try {
      const stop = announceInService(dir, () => ({ servis: [], refuses: {}, engine: sw.state() }), { version: "1", pid: 1 });
      stop();
      assert.deepEqual(readInService(dir)?.engine, { id: "B", fallback: true, until: 5000 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

test("Claude's adapter reads the end of its subscription's quota from its stream", () => {
  const out = JSON.stringify({ type: "result", result: "Claude AI usage limit reached|1700000000" });
  assert.equal(claude.readQuotaEnd(`${JSON.stringify({ type: "result", result: "done" })}\n${out}\n`), 1_700_000_000_000);
  assert.equal(claude.readQuotaEnd(JSON.stringify({ type: "result", result: "done" })), null);
});
