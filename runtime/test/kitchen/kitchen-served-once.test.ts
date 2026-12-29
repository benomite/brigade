import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil, type FakePr } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("two deliveries of one ticket on a made-up project: the first is merged, no cook takes the ticket again, the second is closed unmerged naming the first (#6578)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  fake.options.closesTicketAtOnceOnMerge = false;
  const ticket = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], launched: Kind[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  const first = () => fake.prs.find((pr) => pr.number === 100);
  await turnsUntil(() => first()?.merged === true, kitchen.turn);
  const second: FakePr = { number: 101, head: `cook/${ticket}`, checks: "SUCCESS", merged: false, base: "main", body: `Closes #${ticket}\n\nanother cook's report` };
  fake.prs.push(second);
  fake.issues.get(ticket)?.labels.push("in-pass");
  await turnsUntil(() => second.closed !== undefined || second.merged, kitchen.turn);
  for (let turn = 0; turn < 3; turn++) await kitchen.turn();
  assert.equal(second.merged, false, lines.join("\n"));
  assert.equal(second.closed, `Closed by the kitchen: ticket #${ticket} is already served by https://github.com/o/r/pull/100, so this delivery is not merged.`);
  assert.deepEqual([first()?.merged, launched.filter((kind) => kind === "cook").length, launched.filter((kind) => kind === "pass").length], [true, 1, 1], lines.join("\n"));
  assert.deepEqual([fake.issues.get(ticket)?.closed, fake.issues.get(ticket)?.comments], [true, ["Delivered: merged in https://github.com/o/r/pull/100."]], lines.join("\n"));
});
