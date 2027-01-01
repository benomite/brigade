// A probe that could not conclude is run again; one that found the sandbox leaky is not (#5267).
// A simulated Mac gets POSIX paths, `temporaire` included: the host's tmpdir() is a drive path on Windows, which the sandbox profile refuses (#5273).
import assert from "node:assert/strict";
import { test } from "node:test";
import { configure } from "../src/sandbox/configuration.ts";
import { keepVerdict, startTurn } from "../src/sandbox/detection.ts";
import type { Escape } from "../src/sandbox/escape.ts";
import { kitchenEnclosure } from "../src/launch/kitchen-sandbox.ts";

const fabriquer = (worktree: string) => configure({ worktree, caches: [], hotes: [], home: "/Users/chef" });
// A probe that answers the verdicts in turn, when the test lets it: `finir()` ends the running one.
const suite = (...verdicts: Escape[]) => {
  let appels = 0; let fin: (() => void) | null = null;
  return {
    sonder: () => new Promise<Escape>((resolve) => { const verdict = verdicts[Math.min(appels++, verdicts.length - 1)]!; fin = () => resolve(verdict); }),
    appels: () => appels,
    finir: async () => { fin?.(); fin = null; await new Promise((suite) => setImmediate(suite)); },
  };
};

test("an unknown verdict is not kept: the probe runs again at the next turn, and the sandbox that holds opens the kitchen", async () => {
  const faux = suite({ verdict: "inconnu", raison: "no network" }, { verdict: "tenu" });
  const sonde = keepVerdict("claude-unknown", faux.sonder);
  assert.equal(sonde(fabriquer)?.verdict, "inconnu", "refused while the probe runs");
  await faux.finir();
  assert.equal(sonde(fabriquer)?.verdict, "inconnu");
  startTurn("claude-unknown");
  assert.equal(sonde(fabriquer)?.verdict, "inconnu", "the second probe has just started");
  await faux.finir();
  assert.equal(sonde(fabriquer)?.verdict, "tenu");
  assert.equal(sonde(fabriquer)?.verdict, "tenu");
  assert.equal(faux.appels(), 2, "held is kept");
});

test("a turn runs at most one probe for all its projects, however many ask, and a running probe is not doubled", async () => {
  const faux = suite({ verdict: "inconnu", raison: "no network" });
  const sonde = keepVerdict("claude-turn", faux.sonder);
  for (let projet = 0; projet < 3; projet++) assert.equal(sonde(fabriquer)?.verdict, "inconnu");
  assert.equal(faux.appels(), 1, "three projects while it runs");
  await faux.finir();
  for (let projet = 0; projet < 3; projet++) assert.equal(sonde(fabriquer)?.verdict, "inconnu", "still refused");
  assert.equal(faux.appels(), 1, "three projects after it ended unknown, in the same turn");
  startTurn("claude-turn");
  sonde(fabriquer); sonde(fabriquer);
  assert.equal(faux.appels(), 2, "the next turn probes once");
});

test("a probe that fails is an unknown verdict, not a crash", async () => {
  const sonde = keepVerdict("claude-fails", () => Promise.reject(new Error("boom")));
  sonde(fabriquer);
  await new Promise((suite) => setImmediate(suite));
  const verdict = sonde(fabriquer);
  assert.ok(verdict?.verdict === "inconnu" && verdict.raison.includes("boom"));
});

test("while the probe's claude runs, the event loop is free: the station's timers fire", async () => {
  let battements = 0;
  const horloge = setInterval(() => battements++, 5);
  const sonde = keepVerdict("claude-loop", () => new Promise<Escape>((resolve) => setTimeout(() => resolve({ verdict: "tenu" }), 100)));
  sonde(fabriquer);
  await new Promise((fin) => setTimeout(fin, 150));
  clearInterval(horloge);
  assert.ok(battements >= 5, `${battements} ticks while the probe ran`);
  assert.equal(sonde(fabriquer)?.verdict, "tenu");
});

test("an escapes verdict is kept: the probe does not run at every turn, a new set of probes included", async () => {
  const faux = suite({ verdict: "sorti", raison: "out" }, { verdict: "tenu" });
  keepVerdict("claude-sorti", faux.sonder)(fabriquer);
  await faux.finir();
  startTurn("claude-sorti");
  assert.equal(keepVerdict("claude-sorti", faux.sonder)(fabriquer)?.verdict, "sorti");
  assert.equal(keepVerdict("claude-sorti", faux.sonder)(fabriquer)?.verdict, "sorti");
  assert.equal(faux.appels(), 1);
});

test("an unknown verdict refuses the cook until a probe holds; a sorti stays a refusal", () => {
  for (const verdict of ["inconnu", "sorti"] as const) {
    const refus = kitchenEnclosure({
      env: { HOME: "/Users/chef" }, state: "/s", clone: "/c", worktrees: "/w", hosts: () => [],
      probes: { plateforme: "darwin", existe: () => true, temporaire: () => "/tmp", versionDeClaude: () => "2.1.300", echappement: () => ({ verdict, raison: "why" }) },
    }, "/tmp", true);
    assert.ok("refused" in refus && refus.cause === "sandbox-unusable", verdict);
  }
});

test("the station's refusal for an unusable sandbox carries its cause, for the state file and the app", () => {
  const refus = kitchenEnclosure({
    env: { HOME: "/Users/chef" }, state: "/s", clone: "/c", worktrees: "/w", hosts: () => [],
    probes: { plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300", temporaire: () => "/private/var/folders/xy/T", echappement: () => ({ verdict: "sorti", raison: "out" }) },
  }, "/private/var/folders/xy/T", true);
  assert.ok("refused" in refus && refus.refused.includes("out") && refus.cause === "sandbox-unusable");
});
