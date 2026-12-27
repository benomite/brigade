// Nothing in a sandbox starts a program outside it, and no process of a cook outlives its run (#5262).
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WHAT_CLOSES_IT, probeEscapeAsync } from "../src/sandbox/escape.ts";
import { configure } from "../src/sandbox/configuration.ts";
import { checkLocalSandbox, type Places } from "../src/sandbox/local.ts";
import type { Probes } from "../src/sandbox/detection.ts";
import { quietFolder, pidsOf } from "../src/repositories/ticket-quiet.ts";
import { Undecided } from "../src/shared/worktree-git.ts";
import { posixOnly } from "./support/plateforme.ts";

const mac = { skip: posixOnly("the probe and the Mac sandbox check build POSIX paths and `sh` scripts") };

const fabriquer = (worktree: string) => configure({ worktree, caches: [], hotes: [], home: "/Users/chef" });
// A `claude` that ran the command: what the probe's command does, as far as the test says.
const jouer = (trace: boolean, sortie: boolean) => async (_args: string[], entree: string) => {
  const quoi = /touch '([^']+)'; \/usr\/bin\/open -W -g -j -n '([^']+)'/.exec(entree)!;
  if (trace) writeFileSync(quoi[1]!, "");
  if (sortie) writeFileSync(join(quoi[2]!, "..", "sorti"), "");
};

test("the probe says a program that opens an application outside the sandbox is out", mac, async () => {
  const verdict = await probeEscapeAsync(fabriquer, jouer(true, true), tmpdir());
  assert.equal(verdict.verdict, "sorti");
  assert.ok("raison" in verdict && verdict.raison.includes(WHAT_CLOSES_IT));
});

test("the probe holds when the application never starts, and knows nothing when the command did not run", mac, async () => {
  assert.deepEqual(await probeEscapeAsync(fabriquer, jouer(true, false), tmpdir()), { verdict: "tenu" });
  assert.equal((await probeEscapeAsync(fabriquer, jouer(false, false), tmpdir())).verdict, "inconnu");
});

test("the probe writes its application and trace outside what the sandbox lets the cook write", mac, async () => {
  let travail = "";
  await probeEscapeAsync((worktree) => (travail = worktree, fabriquer(worktree)), async (_a, entree) => { assert.ok(entree.includes(travail)); assert.ok(!entree.includes(`${travail}/Sonde`)); }, tmpdir());
  assert.ok(!existsSync(travail), "the probe leaves nothing behind");
});

const lieux: Places = { home: "/Users/chef", worktrees: "/Users/chef/wt", caches: [] };
const sondes = (echappement: Probes["echappement"]): Probes => ({ plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300 (Claude Code)", temporaire: () => tmpdir(), echappement });

test("a Mac whose sandbox lets a program out launches no cook, and says what closes it", mac, () => {
  const sorti = checkLocalSandbox(sondes(() => ({ verdict: "sorti", raison: `out — ${WHAT_CLOSES_IT}` })), lieux);
  assert.ok(!sorti.ok && sorti.raison.includes("lsopen"));
  assert.ok(!checkLocalSandbox(sondes(() => ({ verdict: "inconnu", raison: "no idea" })), lieux).ok);
  assert.ok(checkLocalSandbox(sondes(() => ({ verdict: "tenu" })), lieux).ok);
});

test("on macOS the kitchen stops every process under a folder before it writes there", async () => {
  const folder = mkdtempSync(join(tmpdir(), "quiet-"));
  let alive = [11, 22];
  const killed: number[] = [];
  await quietFolder({ platform: "darwin", holders: async () => alive, kill: (pid) => { killed.push(pid); alive = alive.filter((one) => one !== pid); }, wait: async () => {} })(folder);
  assert.deepEqual(killed, [11, 22]);
  assert.deepEqual(alive, []);
});

test("a process that cannot be stopped keeps the kitchen from writing: the turn is undecided, not failed", async () => {
  await assert.rejects(quietFolder({ platform: "darwin", holders: async () => [7], kill: () => {}, wait: async () => {}, rounds: 2 })("/x"), (error) => error instanceof Undecided && error.message.includes("7"));
});

test("on Linux the enclosure's own process namespace is what nothing outlives: no look at the folder", async () => {
  await quietFolder({ platform: "linux", holders: async () => { throw new Error("looked"); } })("/x");
});

test("the pids lsof and ps print are read", () => {
  assert.deepEqual(pidsOf("123\n 45 /bin/sh -c x\n\nnope\n123\n"), [123, 45]);
});
