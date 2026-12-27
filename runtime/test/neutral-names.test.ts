// The kitchen's branches and folders name no code host (#6342): the same ticket on either one has the same names, and what a station
// made before the update, ending in the host's name, is still recognised, kept or swept as before.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { branchOf, cookedIssueOfBranch, githubCodeHost, deliveriesOf as githubDeliveries, issueOfBranch, type RawPr } from "../src/code-host/github/github.ts";
import { deliveriesOf as gitlabDeliveries, gitlabCodeHost } from "../src/code-host/gitlab/gitlab.ts";
import { LEGACY_SUFFIX } from "../src/repositories/ticket-repo.ts";
import type { PullRequest } from "../src/kitchen/decide.ts";
import { mergedTicketSweep } from "../src/repositories/merged-ticket-sweep.ts";
import { reviewRepos } from "../src/repositories/review-repo.ts";
import { ticketCooks } from "../src/repositories/ticket-cook.ts";
import { ticketOfWorktree, worktreeSweeper } from "../src/repositories/worktree-sweep.ts";
import { plainSandbox } from "./support/plain-kitchen.ts";

const old = (name: string) => `${name}${LEGACY_SUFFIX}`;
const raw = (headRefName: string): RawPr => ({ number: 5, headRefName, mergeable: "MERGEABLE", commits: { nodes: [] } } as unknown as RawPr);
const mr = (source_branch: string) => ({ iid: 5, title: "t", state: "opened", description: null, source_branch, target_branch: "main", merged_at: null, created_at: "", has_conflicts: false, source_project_id: 1, target_project_id: 1 });

test("a ticket's branch names no code host, and the sweeps of each adapter read it and the older one (#6342)", () => {
  assert.equal(branchOf(7), "cook/7");
  for (const branch of ["cook/7", old("cook/7")]) {
    assert.equal(cookedIssueOfBranch(branch), "7");
    const [onGithub] = githubDeliveries([raw(branch)]), [onGitlab] = gitlabDeliveries([mr(branch)]);
    for (const delivery of [onGithub, onGitlab] as PullRequest[]) assert.deepEqual([delivery.issue, delivery.branch], [7, branch]);
  }
  assert.equal(issueOfBranch("epic/3"), "3");
  assert.equal(cookedIssueOfBranch("epic/3"), undefined);
  assert.equal(cookedIssueOfBranch("cook/7-gitlab"), undefined);
});

test("a PR merged from an older branch still closes its in-pass ticket (#6342)", async () => {
  for (const branch of ["cook/7", old("cook/7")]) {
    const closed: number[] = [];
    const act = { mergedPrs: async () => [{ number: 70, opened: "", merged: "2026-12-19T17:58:08Z", branch }], prBody: async () => "x", link: async () => "", close: async (n: number) => void closed.push(n), labels: async () => undefined };
    await mergedTicketSweep({ act, base: "main", log: () => undefined })([{ number: 7, labels: ["in-pass"] } as never], []);
    assert.deepEqual(closed, [7], branch);
  }
});

test("a closed ticket's folders are swept under the new names and the older ones alike (#6342)", async () => {
  for (const name of ["7", "gates-7", "review-7", "broken-7", "7.commit", "7.ci", "review-7.commit"]) assert.equal(ticketOfWorktree(name), 7, name);
  for (const name of ["7", "gates-7", "review-7", "7.tools.json", "review-7.commit"]) assert.equal(ticketOfWorktree(old(name.replace(/(\.\w+)*$/, "")) + (name.match(/(\.\w+)*$/)?.[0] ?? "")), 7, `older ${name}`);
  assert.equal(ticketOfWorktree(old("review-pr-7")), null);
  const dir = join(realpathSync.native(mkdtempSync(join(tmpdir(), "neutral-"))), "wt");
  const names = ["7", old("8"), old("review-9"), "base", old("base"), "10", old("11")];
  for (const name of names) mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, `${old("8")}.commit`), "x");
  const sweep = worktreeSweeper({ act: { state: async (n: number) => (n >= 10 ? "open" as const : "closed" as const) }, git: async () => "", clone: "/clone", worktrees: dir, runs: join(dir, "..", "runs"), now: () => 0, log: () => undefined });
  await sweep(new Set());
  assert.deepEqual(readdirSync(dir).sort(), [old("11"), "10", "base", old("base")].sort());
});

test("a station updated from before keeps a ticket's folder and its work, under the new name (#6342)", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "neutral-"))), worktrees = join(root, "wt");
  mkdirSync(join(worktrees, old("7"), ".git"), { recursive: true });
  writeFileSync(join(worktrees, old("7"), "work.txt"), "mine");
  mkdirSync(join(worktrees, old("8"), "x"), { recursive: true }); writeFileSync(join(worktrees, old("8"), ".git"), "gitdir: /elsewhere"); // an old worktree of the clone: left to its own move
  const cooks = ticketCooks({ clone: root, worktrees, git: async () => "", sandbox: plainSandbox, log: () => undefined });
  await cooks.finish(7, branchOf(7), "main").catch(() => undefined);
  assert.equal(existsSync(join(worktrees, "7", "work.txt")), true);
  assert.equal(existsSync(join(worktrees, old("7"))), false);
  await cooks.finish(8, branchOf(8), "main").catch(() => undefined);
  assert.equal(existsSync(join(worktrees, old("8"))), true);
  assert.equal(existsSync(join(worktrees, "8")), false);
  await cooks.remove(7); await cooks.remove(8);
  assert.deepEqual(readdirSync(worktrees), []);
});

test("a review folder of the older name is closed, and the kitchen's base folder of the older name goes (#6342)", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "neutral-"))), worktrees = join(root, "wt");
  for (const name of ["review-4", old("review-5"), old("base")]) mkdirSync(join(worktrees, name), { recursive: true });
  const repos = reviewRepos({ git: async () => "", clone: root, worktrees });
  repos.close(join(worktrees, "review-4")); repos.close(join(worktrees, old("review-5")));
  assert.deepEqual(readdirSync(worktrees), [old("base")]);
  await repos.kitchenFolder("main").catch(() => undefined);
  assert.equal(existsSync(join(worktrees, old("base"))), false);
});

test("a delivery is opened on the branch it is given, the ticket's neutral one by default, on either host (#6342)", async () => {
  const heads: string[] = [];
  const gh = (async (args: string[]) => { if (args[0] === "pr" && args[1] === "create") heads.push(args[args.indexOf("--head") + 1] as string); return ""; }) as never;
  const host = githubCodeHost(gh, "o/r");
  await host.openPr(7, "main", "t");
  await host.openPr(7, "main", "t", "", old("cook/7"));
  assert.deepEqual(heads, ["cook/7", old("cook/7")]);
  const sources: string[] = [];
  const gl = { project: (_r: string, p: string) => p, pages: async () => [], call: async (call: { body?: { source_branch?: string }; method: string }) => { if (call.method === "POST") sources.push(call.body?.source_branch as string); return { iid: 1 }; } } as never;
  const lab = gitlabCodeHost(gl, "o/r");
  await lab.openPr(7, "main", "t").catch(() => undefined);
  assert.ok(sources.every((one) => one === "cook/7"), sources.join());
});
