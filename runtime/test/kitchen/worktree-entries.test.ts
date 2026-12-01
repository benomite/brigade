// #4999 — The kitchen removes the worktree entry of a closed ticket whose folder is gone, and no other: not an open ticket's,
// not a folder that still exists. Real git repositories; a fake `gh` that holds issues in memory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openKitchen, gitCli } from "../../src/kitchen/kitchen.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { stdio: "pipe" }).toString();
const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };

type Issue = { number: number; labels: string[]; closed: boolean };

function setup() {
  const root = mkdtempSync(join(tmpdir(), "worktree-entries-"));
  const bare = join(root, "origin.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const seed = join(root, "seed");
  execFileSync("git", ["clone", "-q", bare, seed], { stdio: "pipe" });
  writeFileSync(join(seed, "README"), "hi");
  sh(seed, "add", "README");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "seed");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  const agent = join(root, "agent.sh");
  writeFileSync(agent, "#!/bin/sh\ncat >/dev/null\necho '{\"type\":\"result\",\"result\":\"none\"}'\n", { mode: 0o755 });
  const issues = new Map<number, Issue>();
  const gh: Gh = async (args) => {
    if (args[0] === "api" && args[1]?.startsWith("graphql")) {
      return JSON.stringify({ data: { repository: { issues: { nodes: [...issues.values()].filter((i) => !i.closed).map((i) => ({ number: i.number, title: `T${i.number}`, body: "", author: { login: "chef" }, authorAssociation: "OWNER", labels: { nodes: i.labels.map((name) => ({ name })) }, comments: { totalCount: 0, nodes: [] } })), pageInfo: { hasNextPage: false } }, pullRequests: { nodes: [], pageInfo: { hasNextPage: false } } } } });
    }
    const one = /\/issues\/(\d+)$/.exec(args[1] ?? "");
    if (args[0] === "api" && one !== null) return JSON.stringify({ state: issues.get(Number(one[1]))?.closed ? "closed" : "open", title: "", body: "", author_association: "OWNER", labels: [] });
    return "";
  };
  const open = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, riskPaths: () => [], supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {} });
  const wt = (n: number) => join(root, "wt", `${n}-github`);
  // A ticket's worktree as an older kitchen left it; `folder: false` is a folder that vanished (a restart, an unmounted disk).
  const worktree = (n: number, folder: boolean) => {
    mkdirSync(join(root, "wt"), { recursive: true });
    sh(clone, "worktree", "add", "-q", "-b", `cook/${n}-github`, wt(n), "origin/main");
    if (!folder) rmSync(wt(n), { recursive: true, force: true });
  };
  const known = () => sh(clone, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
  const ticket = (n: number, labels: string[], closed = false) => void issues.set(n, { number: n, labels, closed });
  const knows = (n: number) => known().some((p) => p.endsWith(`${n}-github`));
  // Turns until the kitchen has prepared the ticket's worktree.
  const until = async (kitchen: { turn: () => Promise<void> }, n: number) => {
    for (let i = 0; i < 100 && !existsSync(join(wt(n), ".git")); i++) {
      await kitchen.turn();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(existsSync(join(wt(n), ".git")), `worktree of #${n} prepared`);
  };
  return { clone, open, wt, worktree, known, knows, ticket, until };
}

test("the entry of an open ticket whose folder is gone stays while another ticket is prepared", async () => {
  const s = setup();
  s.ticket(1, ["human"]);
  s.worktree(1, false);
  s.ticket(2, ["fire"]);
  await s.until(s.open(), 2);
  assert.ok(s.knows(1), "the open ticket keeps its entry");
  assert.ok(s.knows(2));
});

test("the entry of a closed ticket whose folder still exists stays; the one whose folder is gone leaves", async () => {
  const s = setup();
  s.ticket(3, ["human"], true);
  s.worktree(3, true);
  s.ticket(4, ["human"], true);
  s.worktree(4, false);
  s.ticket(2, ["fire"]);
  await s.until(s.open(), 2);
  assert.ok(s.knows(3), "a folder that exists keeps its entry");
  assert.ok(existsSync(s.wt(3)));
  assert.ok(!s.knows(4), "the closed ticket's entry without a folder is cleaned up");
});

test("a restart of the kitchen between two steps loses no entry of an open ticket or of an existing folder", async () => {
  const s = setup();
  s.ticket(1, ["human"]);
  s.worktree(1, false);
  s.ticket(3, ["human"], true);
  s.worktree(3, true);
  s.ticket(2, ["fire"]);
  await s.until(s.open(), 2);
  assert.ok(s.knows(1) && s.knows(3));
  // The kitchen restarts: a new one reads the same clone and the same folders, with no memory of the first.
  s.ticket(5, ["fire"]);
  await s.until(s.open(), 5);
  assert.ok(s.knows(1), "the open ticket's entry survives the restart");
  assert.ok(s.knows(3) && existsSync(s.wt(3)), "the existing folder survives the restart");
  assert.ok(s.knows(2) && s.knows(5));
});

test("the kitchen restarts and prepares the open ticket whose own entry stayed with its folder gone", async () => {
  const s = setup();
  s.ticket(1, ["fire"]);
  s.worktree(1, false);
  await s.until(s.open(), 1);
  assert.ok(s.knows(1));
});

test("a ticket whose branch is checked out in a folder that still exists elsewhere is prepared, the folder untouched", async () => {
  const s = setup();
  s.ticket(6, ["fire"]);
  // Not beside the ticket's own folder: a folder beside it is removed by a repair (#5078), any other one is never touched.
  const elsewhere = join(s.wt(6), "..", "..", "elsewhere");
  mkdirSync(join(s.wt(6), ".."), { recursive: true });
  sh(s.clone, "worktree", "add", "-q", "-b", "cook/6-github", elsewhere, "origin/main");
  await s.until(s.open(), 6);
  assert.ok(existsSync(elsewhere), "the other folder stays");
  assert.ok(!s.known().some((p) => p.endsWith("elsewhere")), "only its git entry went, so that the branch is free (#5078)");
  assert.equal(sh(s.wt(6), "rev-parse", "--abbrev-ref", "HEAD").trim(), "cook/6-github");
});
