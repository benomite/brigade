// A git error at a cook's end is never read as "nothing delivered" (#5102): the ticket waits for the supervisor, with no
// try, no new cook, its branch and worktree kept, and a reason with its secrets masked.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { openKitchen, plainGit, plainSandbox } from "../support/plain-kitchen.ts";
import { AGENT, fakeGh, origin, sh, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const SECRET = "ghp_5102secretvalue";
// The cook leaves its work uncommitted, so its end runs every command that reads a delivery.
const UNCOMMITTED = AGENT.replace(` git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work";`, "");
// The cook does nothing at all.
const IDLE = AGENT.replace(` echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work";`, "");

// `broken` answers for a worktree command, given the one before it: null lets git run.
function kitchenWith(script: string, broken: (args: string[], previous: string[]) => string | null) {
  const { root, clone, agent } = origin();
  writeFileSync(agent, script, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  let launched = 0, previous: string[] = [];
  // Only the ticket repository's commands fail (they run in the sandbox, and carry the signature as `-c` settings): what a
  // delivery's commits read in the clone answers.
  const write: Git = (cwd, args, input) => {
    let at = 0;
    while (args[at] === "-c") at += 2;
    const bare = args.slice(at), answer = broken(bare, previous);
    previous = bare;
    return answer === null ? plainGit(cwd, args, input) : answer.startsWith("!") ? Promise.reject(new Error(answer.slice(1))) : Promise.resolve(answer);
  };
  const git = gitCli(env, clone);
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git, sandbox: { ...plainSandbox, write }, secrets: { GH_TOKEN: SECRET },
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "cook") launched += 1; return { command: agent, args: [], input, cwd, env, secrets: {} }; },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { root, clone, fake, issue, kitchen, lines, launched: () => launched };
}

const FAILING: [string, (args: string[], previous: string[]) => string | null][] = [
  ["status, which looks for work left uncommitted", (args) => (args[0] === "status" ? `!git status --porcelain: fatal: unable to read index, token ${SECRET}` : null)],
  ["add, which stages work left uncommitted", (args) => (args[0] === "add" ? `!git add -A: fatal: unable to write new index file, token ${SECRET}` : null)],
  ["diff, which checks the work was committed", (args) => (args[0] === "diff" && args[1] === "--cached" ? `!git diff --cached: fatal: bad object HEAD, token ${SECRET}` : null)],
  ["rev-list, which counts the commits delivered", (args) => (args[0] === "rev-list" ? `!git rev-list --count: fatal: bad revision 'origin/main..HEAD', token ${SECRET}` : null)],
  ["rev-list, which answers something other than a count", (args) => (args[0] === "rev-list" ? `warning: ${SECRET}` : null)],
];

for (const [name, broken] of FAILING) {
  test(`a cook's end whose git ${name} fails is parked for the supervisor, not "nothing delivered" (#5102, 1, 3)`, async () => {
    const k = kitchenWith(UNCOMMITTED, broken);
    await turnsUntil(() => k.lines.some((line) => line.startsWith("#1 parked") || line.startsWith("#1 sent back") || line === "#1 delivered"), k.kitchen.turn);
    const ticket = k.fake.issues.get(k.issue) as FakeIssue;
    assert.ok(k.lines.some((line) => line.startsWith("#1 parked for the supervisor — git cannot tell what its cook delivered")), k.lines.join("\n"));
    assert.ok(ticket.labels.includes("parked"), ticket.labels.join(", "));
    assert.equal(ticket.labels.includes("parked:chef"), false);
    assert.equal(ticket.labels.includes("taken"), false);
    assert.deepEqual(ticket.labels.filter((label) => label.startsWith("try:")), []);
    const comment = ticket.comments.find((body) => body.startsWith("Parked for the supervisor: git cannot tell what its cook delivered")) ?? "";
    assert.match(comment, /\[secret:GH_TOKEN\]/, ticket.comments.join("\n---\n"));
    assert.equal(ticket.comments.some((body) => body.includes(SECRET)), false);
    assert.equal(k.lines.some((line) => line.includes(SECRET)), false);
    assert.equal(ticket.comments.some((body) => /sent back|delivered nothing/i.test(body)), false);
    // A few more turns: no cook starts again, and the branch and the work are where they were.
    for (let i = 0; i < 3; i++) await k.kitchen.turn();
    assert.equal(k.launched(), 1);
    assert.equal(k.fake.prs.length, 0);
    assert.equal(readFileSync(join(k.root, "wt", "1-github", "feature.txt"), "utf8").trim(), "work");
    assert.equal(sh(join(k.root, "wt", "1-github"), "rev-parse", "--verify", "--quiet", "refs/heads/cook/1-github").trim() !== "", true);
  });
}

test("a cook that really delivered nothing is still sent back, with a try counted (#5102, 2)", async () => {
  const k = kitchenWith(IDLE, () => null);
  await turnsUntil(() => k.lines.some((line) => line.startsWith("#1 sent back")), k.kitchen.turn);
  const ticket = k.fake.issues.get(k.issue) as FakeIssue;
  assert.ok(k.lines.some((line) => line.startsWith("#1 sent back — the cook delivered nothing")), k.lines.join("\n"));
  assert.ok(ticket.labels.includes("try:1"), ticket.labels.join(", "));
  assert.equal(ticket.labels.some((label) => label.startsWith("parked")), false);
});

test("a ticket repository git cannot read is parked for the supervisor, with its folder kept and no try counted (#5218)", async () => {
  // The cook commits, then breaks its repository.
  const k = kitchenWith(AGENT.replace(`echo '{"type":"result","result":"Done`, `rm .git/HEAD; echo '{"type":"result","result":"Done`), () => null);
  await turnsUntil(() => k.lines.some((line) => line.startsWith("#1 parked") || line.startsWith("#1 sent back") || line === "#1 delivered"), k.kitchen.turn);
  const ticket = k.fake.issues.get(k.issue) as FakeIssue;
  assert.ok(k.lines.some((line) => line.startsWith("#1 parked for the supervisor — git cannot tell what its cook delivered")), k.lines.join("\n"));
  assert.deepEqual(ticket.labels.filter((label) => label.startsWith("try:")), []);
  assert.ok(existsSync(join(k.root, "wt", "1-github")));
});
