// A probe that could not conclude is run again; one that found the sandbox leaky is not (#5267).
// A simulated Mac gets POSIX paths, `temporaire` included: the host's tmpdir() is a drive path on Windows, which the sandbox profile refuses (#5273).
import assert from "node:assert/strict";
import { test } from "node:test";
import { configurer } from "../src/bac-a-sable/configuration.ts";
import { keepVerdict } from "../src/bac-a-sable/detection.ts";
import type { Echappement } from "../src/bac-a-sable/echappement.ts";
import { kitchenEnclosure } from "../src/bac-a-sable/kitchen-sandbox.ts";

const fabriquer = (worktree: string) => configurer({ worktree, caches: [], hotes: [], home: "/Users/chef" });
const rien = () => {};
const suite = (...verdicts: Echappement[]) => { let appels = 0; return { sonder: () => verdicts[Math.min(appels++, verdicts.length - 1)]!, appels: () => appels }; };

test("an unknown verdict is not kept: the probe runs again, and the sandbox that holds opens the kitchen", () => {
  const faux = suite({ verdict: "inconnu", raison: "no network" }, { verdict: "tenu" });
  const sonde = keepVerdict("claude-unknown", rien, faux.sonder);
  assert.equal(sonde(fabriquer)?.verdict, "inconnu");
  assert.equal(sonde(fabriquer)?.verdict, "tenu");
  assert.equal(sonde(fabriquer)?.verdict, "tenu");
  assert.equal(faux.appels(), 2, "held is kept");
});

test("an escapes verdict is kept: the probe does not run at every turn, a new set of probes included", () => {
  const faux = suite({ verdict: "sorti", raison: "out" }, { verdict: "tenu" });
  assert.equal(keepVerdict("claude-sorti", rien, faux.sonder)(fabriquer)?.verdict, "sorti");
  assert.equal(keepVerdict("claude-sorti", rien, faux.sonder)(fabriquer)?.verdict, "sorti");
  assert.equal(faux.appels(), 1);
});

test("the station's refusal for an unusable sandbox carries its cause, for the state file and the app", () => {
  const refus = kitchenEnclosure({
    env: { HOME: "/Users/chef" }, state: "/s", clone: "/c", worktrees: "/w", hosts: () => [],
    probes: { plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300", temporaire: () => "/private/var/folders/xy/T", echappement: () => ({ verdict: "sorti", raison: "out" }) },
  });
  assert.ok("refused" in refus && refus.refused.includes("out") && refus.cause === "sandbox-unusable");
});
