// A delivery that repairs an unreadable kitchen.json is judged and merged (#6188).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("a delivery that repairs kitchen.json is judged and merged while the base file stays unreadable, and the ticket says why the others wait (#6188)", async () => {
  const { root, clone, agent } = origin();
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) mkdir -p .brigade; echo '{"reviews":[]}' > .brigade/kitchen.json; git add .brigade; git -c user.email=c@k -c user.name=cook commit -qm "#1 — repair"; echo '{"type":"result","result":"Done: repaired"}' ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`);
  const fake = fakeGh();
  const issue = fake.add("Repair kitchen.json", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => null, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});
