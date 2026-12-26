// A cook's plan on its ticket (#4052): the `PLAN:` block a cook writes in its messages, kept by the kitchen in one comment
// of its own, posted once and edited when the plan changes.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cookPlans, cookText } from "../src/kitchen/cook-plan.ts";
import { PLAN_HEAD, planComment, planIn } from "../src/shared/cook-plan.ts";
import { gestures } from "../src/code-host/registry.ts"; import { type Gh } from "../src/code-host/github/gh.ts";
import type { Kind, Run } from "../src/kitchen/runs.ts";
import { AGENT, fakeGh, origin, turnsUntil } from "./support/fake-kitchen.ts";
import { openKitchen } from "./support/plain-kitchen.ts";
import { gitCli } from "../src/kitchen/kitchen.ts";
import { ENV_GIT } from "./outils.ts";

const said = (text: string, parent: string | null = null) => JSON.stringify({ type: "assistant", parent_tool_use_id: parent, message: { content: [{ type: "text", text }] } });

test("the plan is the last `PLAN:` block: one step per line, done, in progress or next, at most eight, each cut at 100 characters", () => {
  const text = ["PLAN:", "- [ ] old", "", "Now:", "PLAN:", "", "- [x] Read the ticket", "- [>] Write the test", "* [ ] Commit", "Then the work."].join("\n");
  assert.deepEqual(planIn(text), [{ text: "Read the ticket", state: "done" }, { text: "Write the test", state: "doing" }, { text: "Commit", state: "next" }]);
  assert.equal(planIn("no plan here\n- [x] a step without its line"), null);
  assert.equal(planIn("PLAN:\nnothing listed"), null);
  const long = planIn(["PLAN:", ...Array.from({ length: 10 }, (_, n) => `- [ ] step ${n} ${"x".repeat(120)}`)].join("\n")) ?? [];
  assert.equal(long.length, 8);
  assert.equal(long[0]?.text.length, 100);
  assert.ok(long[0]?.text.endsWith("…"));
});

test("the kitchen's comment reads back as the same plan, under its own first line", () => {
  const steps = [{ text: "Read", state: "done" as const }, { text: "Test", state: "doing" as const }, { text: "Commit", state: "next" as const }];
  assert.equal(planComment(steps), `${PLAN_HEAD}\n\n- [x] Read\n- [>] Test\n- [ ] Commit`);
  assert.deepEqual(planIn(planComment(steps), PLAN_HEAD), steps);
  assert.equal(planIn(planComment(steps)), null, "a cook's own PLAN: line is not the comment's");
});

test("only the main agent's own messages are read: a subagent's, a tool's output and the final result are not", () => {
  const dir = mkdtempSync(join(tmpdir(), "plan-"));
  const stream = join(dir, "stream.jsonl");
  writeFileSync(stream, [
    said("PLAN:\n- [>] mine"),
    said("PLAN:\n- [>] a subagent's", "toolu_1"),
    JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "PLAN:\n- [>] a file the cook read" }] } }),
    JSON.stringify({ type: "result", result: "PLAN:\n- [x] the report" }),
    "{ cut",
  ].join("\n"));
  assert.deepEqual(planIn(cookText(stream)), [{ text: "mine", state: "doing" }]);
  assert.equal(cookText(join(dir, "none.jsonl")), "");
});

function cookRun(root: string, issue: number, kind: Kind = "cook"): Run {
  const dir = join(root, `${kind}-${issue}`);
  mkdirSync(dir, { recursive: true });
  return { kind, issue, pr: null, started: 0, worktree: null, name: `${kind}-${issue}`, dir };
}

test("a plan is posted once, edited only when it changes, masked, and posted again if its comment was deleted", async () => {
  const root = mkdtempSync(join(tmpdir(), "plans-"));
  const calls: Array<{ args: string[]; body: string }> = [];
  let failWith: string | null = null;
  const gh: Gh = async (args, input) => {
    calls.push({ args, body: input ?? "" });
    if (failWith !== null) throw new Error(failWith);
    return JSON.stringify({ id: 77 });
  };
  const lines: string[] = [];
  const publish = cookPlans({ act: gestures(gh, "o/r"), mask: (text) => text.replaceAll("s3cret", "***"), log: (line) => lines.push(line) });
  const run = cookRun(root, 12);
  const pass = cookRun(root, 13, "pass");
  writeFileSync(join(pass.dir, "stream.jsonl"), said("PLAN:\n- [>] judge"));
  await publish([run, pass]);
  assert.equal(calls.length, 0, "no plan written yet, and a pass has none");

  writeFileSync(join(run.dir, "stream.jsonl"), said("PLAN:\n- [>] Read s3cret\n- [ ] Commit"));
  await publish([run]);
  assert.deepEqual(calls.map(({ args }) => args.slice(0, 4).join(" ")), ["api -X POST repos/o/r/issues/12/comments"]);
  assert.equal(calls[0]?.body, `${PLAN_HEAD}\n\n- [>] Read ***\n- [ ] Commit`);
  await publish([run]);
  assert.equal(calls.length, 1, "the same plan is not written again");

  writeFileSync(join(run.dir, "stream.jsonl"), [said("PLAN:\n- [>] Read\n- [ ] Commit"), said("PLAN:\n- [x] Read\n- [>] Commit")].join("\n"));
  await publish([run]);
  assert.deepEqual(calls.slice(1).map(({ args, body }) => [args.slice(0, 4).join(" "), body]), [["api -X PATCH repos/o/r/issues/comments/77", `${PLAN_HEAD}\n\n- [x] Read\n- [>] Commit`]]);

  writeFileSync(join(run.dir, "stream.jsonl"), said("PLAN:\n- [x] Read\n- [x] Commit"));
  failWith = "gh api: Not Found (HTTP 404)";
  await publish([run]);
  assert.match(lines.join("\n"), /^#12 its cook's plan was not written — gh api: Not Found/m);
  failWith = null;
  await publish([run]);
  assert.deepEqual(calls.at(-1)?.args.slice(0, 4), ["api", "-X", "POST", "repos/o/r/issues/12/comments"], "the deleted comment is posted again");
});

test("through the kitchen's turn: a cook that writes its plan gets the kitchen's comment on its ticket, before its delivery", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  writeFileSync(agent, AGENT.replace(`*"Tu es un **cook**"*) `, `*"Tu es un **cook**"*) printf '%s\\n' '${said("PLAN:\n- [x] Read the ticket\n- [>] Write the feature")}'; `), { mode: 0o755 });
  const posted: string[] = [];
  const gh: Gh = (args, input) => {
    if (args.slice(0, 4).join(" ") !== `api -X POST repos/o/r/issues/${issue}/comments`) return fake.gh(args, input);
    posted.push(input ?? "");
    return Promise.resolve(JSON.stringify({ id: 5 }));
  };
  const lines: string[] = [];
  const env = { ...ENV_GIT };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => lines.includes(`#${issue} delivered`), kitchen.turn);
  assert.deepEqual(posted, [`${PLAN_HEAD}\n\n- [x] Read the ticket\n- [>] Write the feature`], lines.join("\n"));
});
