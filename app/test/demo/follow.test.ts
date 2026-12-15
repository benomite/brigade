// Le ticket de démo suivi, sa PR fusionnée, et la démo lancée sur cet ordinateur (#5595) : contre un `gh` doublure qui note ses appels.
import assert from "node:assert/strict";
import { test } from "node:test";
import { followTheDemo, mergeTheDemo, startTheDemo } from "../../src/demo/follow.ts";
import type { Result, Run } from "../../src/account/demo/demo.ts";

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
function gh(state: { prs: Array<{ number: number; state: string }>; labels: string[]; fail?: string }) {
  const calls: string[][] = [];
  const run: Run = async (_, args) => {
    calls.push(args);
    if (state.fail !== undefined) return { code: 1, stdout: "", stderr: state.fail };
    return args[0] === "pr" && args[1] === "list" ? ok(JSON.stringify(state.prs)) : args[0] === "issue" ? ok(JSON.stringify({ labels: state.labels.map((name) => ({ name })) })) : ok();
  };
  return { run, calls };
}
const step = async (state: Parameters<typeof gh>[0]) => followTheDemo("newbie/brigade-demo", 1, gh(state).run);

test("the demo ticket is followed step by step: queued, taken, pull request open, ready to merge, merged", async () => {
  assert.deepEqual(await step({ prs: [], labels: ["fire"] }), { state: "followed", step: "queued" });
  assert.deepEqual(await step({ prs: [], labels: ["fire", "taken"] }), { state: "followed", step: "cooking" });
  assert.deepEqual(await step({ prs: [{ number: 2, state: "OPEN" }], labels: ["in-pass"] }), { state: "followed", step: "pr-open", pr: 2 });
  assert.deepEqual(await step({ prs: [{ number: 2, state: "OPEN" }], labels: ["parked:chef", "approved"] }), { state: "followed", step: "ready", pr: 2 });
  assert.deepEqual(await step({ prs: [{ number: 2, state: "MERGED" }], labels: [] }), { state: "followed", step: "merged" });
});

test("a failed reading says its plain sentence and next step", async () => {
  const read = await step({ prs: [], labels: [], fail: "could not resolve host: api.github.com" });
  assert.equal(read.state === "failed" && /internet connection/.test(read.reason), true);
});

test("Merge merges the pull request of the demo repository and says so; a refusal says why", async () => {
  const { run, calls } = gh({ prs: [], labels: [] });
  assert.deepEqual(await mergeTheDemo("newbie/brigade-demo", 2, run), { state: "merged" });
  assert.deepEqual(calls, [["pr", "merge", "2", "--repo", "newbie/brigade-demo", "--squash"]]);
  const refused = await mergeTheDemo("newbie/brigade-demo", 2, gh({ prs: [], labels: [], fail: "gh auth login" }).run);
  assert.equal(refused.state === "failed" && /not signed in/.test(refused.reason), true);
});

const demo = { state: "ready" as const, project: "brigade-demo", repository: "newbie/brigade-demo", base: "main", reused: false, issue: { url: "u", opened: true } };
test("one call creates the demo, opens it, and starts the kitchen on this computer, with no station question", async () => {
  const calls: string[] = [];
  const started = await startTheDemo({
    create: async () => (calls.push("create"), demo),
    open: async (name, repository, base) => (calls.push(`open ${name} ${repository} ${base}`), { state: "open", project: name, repository, folder: "/f", cloned: true }),
    serve: async (repository) => (calls.push(`serve ${repository}`), { depots: [repository] }),
  });
  assert.deepEqual(calls, ["create", "open brigade-demo newbie/brigade-demo main", "serve newbie/brigade-demo"]);
  assert.equal(started.state, "ready");
});

test("a creation that fails stops there; a kitchen that cannot start says so", async () => {
  const failed = { state: "failed" as const, project: "brigade-demo", repository: "newbie/brigade-demo", cause: "network" as const, reason: "GitHub cannot be reached" };
  const never = async () => assert.fail("not reached");
  assert.deepEqual(await startTheDemo({ create: async () => failed, open: never, serve: never }), failed);
  const open = async (name: string, repository: string) => ({ state: "open" as const, project: name, repository, folder: "/f", cloned: true });
  const refused = await startTheDemo({ create: async () => demo, open, serve: async () => ({ refus: "this computer is not a Mac" }) });
  assert.equal(refused.state === "failed" && /could not start cooking it: this computer is not a Mac/.test(refused.reason), true);
});
