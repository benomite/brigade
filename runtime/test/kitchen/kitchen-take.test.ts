// The kitchen's takes: a ready ticket taken despite a failing step, a take that fails every turn, a pass beside a running cook (split from kitchen.test.ts, #6304).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { openKitchen, ROOMY } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import { GitTimeout } from "../../src/shared/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

// A kitchen on a clone of the fake origin: `agent` launched for every kind with `env`, two places, no supervisor,
// each log line kept in `lines`; `more` adds or replaces options.
const kitchenOn = (on: { gh: Gh; root: string; clone: string; agent: string; env: NodeJS.ProcessEnv; lines: string[] }, more: Partial<Parameters<typeof openKitchen>[0]> = {}) =>
  openKitchen({
    repo: "o/r", base: "main", clone: on.clone, worktrees: join(on.root, "wt"), state: join(on.root, "state"), gh: on.gh, git: gitCli(on.env, on.clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: on.agent, args: [], input, cwd, env: on.env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => on.lines.push(line), ...more,
  });

// An unreadable state file no longer throws (#6402, broken-state-files.test.ts): the step that throws here is the disk's watch.
test("a step before the decision that throws every turn (a disk that cannot be read) is logged and never keeps a ready ticket from being taken (#5915)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { disk: { ...ROOMY, space: () => { throw new Error("statfs: EIO"); } } });
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.ok(lines.some((line) => /^the station's disk could not be watched — statfs: EIO$/.test(line)), lines.join("\n"));
});

test("eight open unparked fire + prio:2 + triage tickets with model, effort and spent labels, no agent, no open PR: a cook is launched on the first (#5925)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const labels = ["fire", "prio:2", "triage", "model:sonnet", "effort:medium", "spent:2"];
  const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, labels));
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  await turnsUntil(() => numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), kitchen.turn);
  assert.ok(numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), lines.join("\n"));
});

test("a ready ticket the idle kitchen holds says the exact reason in a comment on it, once (#5927)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const held = fake.add("Held", ["fire", "prio:2", "triage", "model:sonnet", "effort:medium", "human"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  await kitchen.turn(); await kitchen.turn();
  const said = fake.issues.get(held)?.comments ?? [];
  assert.equal(said.length, 1, lines.join("\n"));
  assert.match(said[0] ?? "", /^The kitchen holds this ticket, no cook takes it: it carries `human`: it waits for a person\./);
});

test("fire tickets of an epic that waits only for the chef (approved, mergeable) are taken, no agent running; so are those of an unparked epic (#5927)", async () => {
  const { root, clone, agent } = origin();
  const labels = ["fire", "prio:2", "triage", "model:sonnet", "effort:medium"];
  for (const epicLabels of [["epic", "prio:2", "parked:chef", "approved"], ["epic", "prio:2"]] as string[][]) {
    const fake = fakeGh();
    const epic = fake.add("Phase 2", epicLabels);
    const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, labels, `Epic: #${epic}`));
    const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
    const lines: string[] = [];
    const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
    const started = () => numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true);
    await turnsUntil(started, kitchen.turn);
    assert.ok(started(), `${epicLabels.join(",")}\n${lines.join("\n")}`);
  }
});

test("a take that fails every turn (a temporary error on `taken`) is said on the ticket after three turns, once, and read in the supervisor's reasons (#5961)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const top = fake.add("Top", ["fire", "prio:1", "triage", "model:sonnet", "effort:medium", "spent:2"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const gh: typeof fake.gh = async (args, input) => {
    if (args.includes("--add-label") && args[args.indexOf("--add-label") + 1] === "taken") throw new Error("gh: HTTP 502");
    return fake.gh(args, input);
  };
  const kitchen = kitchenOn({ gh, root, clone, agent, env, lines });
  for (let i = 0; i < 5; i++) await kitchen.turn();
  const said = (fake.issues.get(top)?.comments ?? []).filter((body) => body.includes("fails, no cook starts"));
  assert.equal(said.length, 1, lines.join("\n"));
  assert.match(said[0] ?? "", /^The kitchen tries to take this ticket and fails, no cook starts: gh: HTTP 502\./);
});

test("the supervisor's input names a take that fails every turn, though the ticket is decided for a take in that turn (#5961)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const top = fake.add("Top", ["fire", "prio:1", "triage", "model:sonnet", "effort:medium", "spent:2"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const gh: typeof fake.gh = async (args, input) => {
    if (args.includes("--add-label") && args[args.indexOf("--add-label") + 1] === "taken") throw new Error("gh: HTTP 502");
    return fake.gh(args, input);
  };
  const lines: string[] = [], supervisors: string[] = [];
  let clock = 1_000_000;
  const kitchen = kitchenOn({ gh, root, clone, agent, env, lines }, {
    now: () => clock, supervisorEveryMs: 1000,
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "supervisor") supervisors.push(input ?? ""); return kind === "supervisor" ? { command: process.execPath, args: ["-e", "setTimeout(() => {}, 900)"], input, cwd, env, secrets: {} } : { command: agent, args: [], input, cwd, env, secrets: {} }; },
  });
  // A supervisor run lasts several turns, as on Windows: the count in the reason keeps rising, so any count from 3 on is the reason.
  const stuck = /its take failed (\d+) turns in a row/;
  const stuckFor = (input: string) => Number(stuck.exec(input)?.[1] ?? 0);
  const named = () => supervisors.some((input) => input.includes(`#${top} `) && stuckFor(input) >= 3);
  await turnsUntil(named, async () => { await kitchen.turn(); clock += 5000; }, 200);
  assert.ok(supervisors.some((input) => input.includes(`#${top} `) && stuckFor(input) >= 3 && input.includes(" turns in a row: gh: HTTP 502")), `${supervisors.length} supervisors\n${lines.join("\n")}`);
});

test("a secret in the error of a stuck take reaches neither the ticket comment nor the supervisor's input (#5961)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const top = fake.add("Top", ["fire", "prio:1", "triage", "model:sonnet", "effort:medium", "spent:2"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const gh: typeof fake.gh = async (args, input) => {
    if (args.includes("--add-label") && args[args.indexOf("--add-label") + 1] === "taken") throw new Error("gh: HTTP 502 with hunter2-secret");
    return fake.gh(args, input);
  };
  const lines: string[] = [], supervisors: string[] = [];
  let clock = 1_000_000;
  const kitchen = kitchenOn({ gh, root, clone, agent, env, lines }, {
    now: () => clock, supervisorEveryMs: 1000, secrets: { TOKEN: "hunter2-secret" },
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "supervisor") supervisors.push(input ?? ""); return { command: agent, args: [], input, cwd, env, secrets: {} }; },
  });
  // A supervisor run lasts longer on Windows: the turns go on until one launched after the third failed take has read the reason.
  const stuck = /its take failed (\d+) turns in a row/;
  const stuckFor = (input: string) => Number(stuck.exec(input)?.[1] ?? 0);
  const named = () => supervisors.some((input) => input.includes(`#${top} `) && stuckFor(input) >= 3);
  await turnsUntil(named, async () => { await kitchen.turn(); clock += 5000; }, 200);
  const said = (fake.issues.get(top)?.comments ?? []).filter((body) => body.includes("fails, no cook starts"));
  assert.equal(said.length, 1, lines.join("\n"));
  assert.ok(supervisors.some((input) => stuckFor(input) >= 3), lines.join("\n"));
  assert.ok(!said.join("\n").includes("hunter2-secret") && !supervisors.some((input) => input.includes("hunter2-secret")));
});

test("open unparked fire tickets, no agent, no PR: a cook is launched though a step before the decision is stopped at its git time limit every turn (#5977)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const epic = fake.add("An epic", ["epic", "prio:1", "in-pass"]);
  fake.options.epicBranches.push(epic);
  const labels = ["fire", "prio:2", "triage", "model:sonnet", "effort:medium", "spent:2"];
  const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, labels));
  const env = { ...ENV_GIT };
  const stalled: Git = (cwd, args, input) => (args.some((arg) => arg.includes(`epic/${epic}`) || arg.includes(`epic-${epic}`)) ? Promise.reject(new GitTimeout(`git ${args.join(" ")}: stopped after 120 s, its time limit`)) : gitCli(env, clone)(cwd, args, input));
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { git: stalled });
  await turnsUntil(() => numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), kitchen.turn);
  assert.ok(numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), lines.join("\n"));
});

test("open unparked fire tickets with prio and spent labels, no agent, no PR: a cook is launched in the first turn though an epic's upkeep is stopped at its git time limit (#6023)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const epic = fake.add("An epic", ["epic", "prio:1"]);
  fake.options.epicBranches.push(epic);
  const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, ["fire", "prio:2", "triage", "spent:2"]));
  const env = { ...ENV_GIT };
  let fetches = 0; // the three upkeep steps of the epic branches fetch first; the take's own fetch then answers
  const stalled: Git = (cwd, args, input) => (args.includes("--prune") && fetches++ < 3 ? Promise.reject(new GitTimeout(`git ${args.join(" ")}: stopped after 120 s, its time limit`)) : gitCli(env, clone)(cwd, args, input));
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { git: stalled });
  await kitchen.turn();
  assert.ok(numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), lines.join("\n"));
  assert.ok(lines.some((line) => /the epic branches could not be kept green — .*time limit/.test(line)), lines.join("\n"));
});

test("an in-pass ticket with a green, conflict-free PR gets its pass while a cook for another ticket is running (#6128)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const [first, second] = [fake.add("First", ["fire", "prio:1"]), fake.add("Second", ["fire", "prio:2"])] as [number, number];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], slow = join(root, "slow-agent.sh");
  writeFileSync(slow, "#!/bin/sh\nsleep 30\n", { mode: 0o755 });
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, {
    places: () => 2,
    launch: (kind: Kind, cwd, _write, _calibration, input) => ({ command: kind === "cook" && basename(cwd) === `${second}` ? slow : agent, args: [], input, cwd, env, secrets: {} }),
  });
  await turnsUntil(() => lines.includes(`#${first} in review (PR #100)`) || fake.issues.get(first)?.closed === true, kitchen.turn);
  assert.ok(lines.includes(`#${second} taken`), lines.join("\n"));
  assert.ok(lines.includes(`#${first} in review (PR #100)`), lines.join("\n"));
});
