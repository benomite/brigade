// What fails while the station sleeps or has no network counts no try and parks nothing, and is made again once the network
// is back (#6278): on 22 December the chef's Mac lost its DNS from 23:31 UTC and a ticket was parked after three tries.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { station } from "../../src/supervision/station-pause.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { AGENT, fakeGh, origin, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

const NO_DNS = "Command failed: git fetch --quiet --prune origin\nfatal: unable to access 'https://github.com/o/r/': Could not resolve host: github.com";

// A project whose clone's fetch fails as with no DNS while `net.lost`, and whose station's resolver says the same; `agent`: the agent's script.
function project(agent = AGENT) {
  const { root, clone } = origin(), script = join(root, "agent-of-test.sh");
  writeFileSync(script, agent.replaceAll("<root>", root.replaceAll("\\", "/")), { mode: 0o755 });
  const fake = fakeGh(), lines: string[] = [], net = { lost: false }, real = gitCli({ ...ENV_GIT }, clone);
  const git: Git = (cwd, args, input, bytes) => (net.lost && args[0] === "fetch" ? Promise.reject(new Error(NO_DNS)) : real(cwd, args, input, bytes));
  station.reach = async () => !net.lost;
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git,
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: script, args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { root, fake, lines, net, kitchen };
}
const counted = (issue: FakeIssue) => [issue.labels.filter((label) => /^(try:|parked)/.test(label)), issue.comments.filter((body) => /take failed|Sent back|Parked/.test(body))];

test("a take that fails while the station has no network counts no try and parks nothing; once it is back the ticket is cooked (#6278)", async (t) => {
  t.mock.method(console, "log", () => {});
  const p = project();
  await station.round(60_000); // the kitchen's first round: the station's resolver finds the code host
  const ticket = p.fake.add("Add a feature", ["fire"]);
  p.net.lost = true;
  for (let i = 0; i < 4; i++) await p.kitchen.turn();
  const issue = p.fake.issues.get(ticket) as FakeIssue;
  assert.deepEqual(counted(issue), [[], []], p.lines.join("\n"));
  assert.ok(p.lines.some((line) => line.endsWith("the station slept or had no network meanwhile: no try counted")), p.lines.join("\n"));
  p.net.lost = false;
  await turnsUntil(() => p.lines.includes(`#${ticket} delivered`), p.kitchen.turn);
  assert.deepEqual(counted(issue), [[], []]);
});

test("a cook that ends in failure while the station has no network is dropped, no try counted, and its ticket is cooked again once the network is back (#6278)", async (t) => {
  t.mock.method(console, "log", () => {});
  // Its first cook ends as Claude Code does with no network: an error, nothing committed.
  const p = project(AGENT.replace("input=$(cat)", `input=$(cat)\nif [ ! -e "<root>/tried" ]; then touch "<root>/tried"; echo '{"type":"result","is_error":true,"result":"API Error: Connection error."}'; exit 1; fi`));
  await station.round(60_000);
  const ticket = p.fake.add("Add a feature", ["fire"]);
  await turnsUntil(() => p.lines.includes(`#${ticket} taken`), p.kitchen.turn);
  // The network goes, and comes back before the kitchen reads the cook's end.
  p.net.lost = true;
  await station.online();
  p.net.lost = false;
  await station.online();
  await turnsUntil(() => p.lines.includes(`#${ticket} delivered`), p.kitchen.turn);
  assert.ok(p.lines.includes(`cook-${ticket} ended in failure while the station slept or had no network: dropped, no try counted, its ticket is taken again`), p.lines.join("\n"));
  assert.deepEqual(counted(p.fake.issues.get(ticket) as FakeIssue), [[], []], p.lines.join("\n"));
});
