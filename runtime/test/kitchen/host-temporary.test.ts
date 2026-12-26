// A temporary GitHub error while the kitchen applies an agent's gesture is retried later, never parked for the chef (#5135).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { TEMPORARY_LIMIT } from "../../src/kitchen/host-temporary.ts";
import { fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import { gestures } from "../../src/code-host/registry.ts"; import { type Gh } from "../../src/code-host/github/gh.ts";
import { split } from "../../src/epics/split.ts";
import type { Issue } from "../../src/kitchen/decide.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const ERROR = "gh issue edit: GraphQL: Something went wrong while executing your query. (updateIssue)";

// A manager that calibrates the ticket; GitHub refuses the calibration `failures` times with a temporary error.
function setup(failures: number) {
  const { root, clone } = origin();
  const answer = `Calibrated.\n\n\`\`\`json\n${JSON.stringify({ actions: [{ calibrate: 1, model: "sonnet", effort: "low" }] })}\n\`\`\``;
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh\ncat >/dev/null\ncat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Something vague", []);
  let refused = 0;
  const gh: Gh = async (args, input) => {
    if (args[1] === "edit" && args.some((arg) => arg.includes("model:sonnet")) && refused < failures * 2) { refused += 1; throw new Error(ERROR); }
    return fake.gh(args, input);
  };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(process.env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: process.env, secrets: {} }), places: () => (fake.issues.get(issue)?.labels.some((label) => label.startsWith("model:")) ? 0 : 1), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, issue, kitchen, lines };
}

test("one temporary GitHub error on a gesture: the manager is called again, the ticket is never parked for the chef nor given a try", async () => {
  const { fake, issue, kitchen, lines } = setup(1);
  await turnsUntil(() => fake.issues.get(issue)?.labels.includes("model:sonnet") === true, kitchen.turn);
  const labels = fake.issues.get(issue)?.labels ?? [];
  assert.ok(labels.includes("model:sonnet"), lines.join("\n"));
  assert.deepEqual(labels.filter((label) => label.startsWith("parked") || label.startsWith("try:")), [], lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 2, lines.join("\n"));
});

test("a temporary GitHub error that lasts: the ticket is parked for the supervisor, with the GitHub error in the reason", async () => {
  const { fake, issue, kitchen, lines } = setup(100);
  await turnsUntil(() => fake.issues.get(issue)?.labels.includes("parked") === true, kitchen.turn);
  const ticket = fake.issues.get(issue);
  assert.deepEqual(ticket?.labels.filter((label) => label.startsWith("parked") || label.startsWith("try:")), ["parked"], lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, TEMPORARY_LIMIT, lines.join("\n"));
  assert.match(ticket?.comments.at(-1) ?? "", /Parked for the supervisor: .*Something went wrong while executing your query/);
});

test("a lone ticket's split that fails on the 2nd child is retried: each child exists exactly once", async () => {
  const fake = fakeGh();
  const lone = fake.add("Big", []);
  let creates = 0, refused = false;
  const gh: Gh = async (args, input) => {
    if (args[0] === "issue" && args[1] === "create") { creates += 1; if (creates === 2 && !refused) { refused = true; throw new Error(ERROR); } }
    return fake.gh(args, input);
  };
  const context = { act: gestures(gh, "o/r"), gh, repo: "o/r", base: "main", says: "", issues: new Map([[lone, { number: lone, labels: [] } as unknown as Issue]]) };
  const tickets = [{ title: "A", body: "a" }, { title: "B", body: "b" }, { title: "C", body: "c" }];
  await assert.rejects(split(context, context.issues.get(lone) as Issue, { tickets }), /Something went wrong/);
  const children = await split(context, context.issues.get(lone) as Issue, { tickets });
  assert.equal(children.length, 3);
  assert.deepEqual([...fake.issues.values()].map((one) => one.title), ["Big", "A", "B", "C"]);
});
