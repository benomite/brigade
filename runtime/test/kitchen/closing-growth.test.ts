// A closing ticket only removes code: its pull request that adds as many lines as it removes, or more, is not merged (#5671).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { isClosing } from "../../src/shared/closing.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";

async function delivered(title: string, body: string, lines: { additions: number; deletions: number }) {
  const { root, clone, agent } = origin();
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const fake = fakeGh();
  const number = fake.add(title, ["fire"], body);
  const log: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => log.push(line),
  });
  await turnsUntil(() => fake.prs.length > 0, kitchen.turn);
  Object.assign(fake.prs[0]!, lines); // before the pass ends: the merge reads the counts then
  const issue = fake.issues.get(number)!;
  await turnsUntil(() => fake.prs[0]!.merged || issue.comments.some((one) => /closing ticket/.test(one)), kitchen.turn).catch(() => assert.fail(log.join("\n")));
  return { pr: fake.prs[0]!, issue, log };
}

test("the closer's mark and the title `Closing pass on …` both make a closing ticket; nothing else does (#5671)", () => {
  assert.equal(isClosing({ title: "Closing pass on app/src", body: "" }), true);
  assert.equal(isClosing({ title: "Prune", body: "x\n<!-- brigade:fermeture -->" }), true);
  assert.equal(isClosing({ title: "Add a closing pass", body: "no mark" }), false);
});

test("a closing PR that adds as many lines as it removes is not merged: the ticket goes back to its cook with both counts (#5671)", async () => {
  const { pr, issue } = await delivered("Closing pass on the runtime", "", { additions: 40, deletions: 40 });
  assert.equal(pr.merged, false);
  assert.ok(issue.labels.includes("try:1"), issue.labels.join(","));
  assert.ok(issue.comments.some((one) => /adds 40 lines and removes 40/.test(one)), issue.comments.join("\n"));
});

test("a closing PR marked in its body that adds more than it removes is not merged either (#5671)", async () => {
  const { pr, issue } = await delivered("Prune", "<!-- brigade:fermeture -->", { additions: 50, deletions: 10 });
  assert.equal(pr.merged, false);
  assert.ok(issue.comments.some((one) => /adds 50 lines and removes 10/.test(one)), issue.comments.join("\n"));
});

test("a closing PR that removes more lines than it adds merges like any ticket (#5671)", async () => {
  const { pr } = await delivered("Closing pass on the runtime", "", { additions: 9, deletions: 10 });
  assert.equal(pr.merged, true);
});

test("a ticket that is not a closing one merges whatever its PR adds (#5671)", async () => {
  const { pr } = await delivered("Add a feature", "", { additions: 500, deletions: 0 });
  assert.equal(pr.merged, true);
});
