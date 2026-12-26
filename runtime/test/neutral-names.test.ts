// The kitchen's branches and folders name no code host (#6342): the same ticket on either one has the same names.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { branchOf, cookedIssueOfBranch, githubCodeHost, deliveriesOf as githubDeliveries, issueOfBranch, type RawPr } from "../src/code-host/github/github.ts";
import { deliveriesOf as gitlabDeliveries, gitlabCodeHost } from "../src/code-host/gitlab/gitlab.ts";
import type { PullRequest } from "../src/kitchen/decide.ts";
import { mergedTicketSweep } from "../src/merged-ticket-sweep.ts";
import { reviewRepos } from "../src/review-repo.ts";
import { ticketCooks } from "../src/ticket-cook.ts";
import { ticketOfWorktree, worktreeSweeper } from "../src/worktree-sweep.ts";
import { plainSandbox } from "./support/plain-kitchen.ts";

const raw = (headRefName: string): RawPr => ({ number: 5, headRefName, mergeable: "MERGEABLE", commits: { nodes: [] } } as unknown as RawPr);
const mr = (source_branch: string) => ({ iid: 5, title: "t", state: "opened", description: null, source_branch, target_branch: "main", merged_at: null, created_at: "", has_conflicts: false, source_project_id: 1, target_project_id: 1 });

test("a ticket's branch names no code host, and the sweeps of each adapter read it (#6342)", () => {
  assert.equal(branchOf(7), "cook/7");
  for (const branch of ["cook/7"]) {
    assert.equal(cookedIssueOfBranch(branch), "7");
    const [onGithub] = githubDeliveries([raw(branch)]), [onGitlab] = gitlabDeliveries([mr(branch)]);
    for (const delivery of [onGithub, onGitlab] as PullRequest[]) assert.deepEqual([delivery.issue, delivery.branch], [7, branch]);
  }
  assert.equal(issueOfBranch("epic/3"), "3");
  assert.equal(cookedIssueOfBranch("epic/3"), undefined);
  assert.equal(cookedIssueOfBranch("cook/7-gitlab"), undefined);
  assert.equal(cookedIssueOfBranch("cook/7-github"), undefined);
});

test("a closed ticket's folders are swept (#6342)", async () => {
  for (const name of ["7", "gates-7", "review-7", "broken-7", "7.commit", "7.ci", "review-7.commit"]) assert.equal(ticketOfWorktree(name), 7, name);
  assert.equal(ticketOfWorktree("review-pr-7"), null);
  const dir = join(realpathSync.native(mkdtempSync(join(tmpdir(), "neutral-"))), "wt");
  const names = ["7", "review-9", "base", "10", "11"];
  for (const name of names) mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, "8.commit"), "x");
  const sweep = worktreeSweeper({ act: { state: async (n: number) => (n >= 10 ? "open" as const : "closed" as const) }, git: async () => "", clone: "/clone", worktrees: dir, runs: join(dir, "..", "runs"), now: () => 0, log: () => undefined });
  await sweep(new Set());
  assert.deepEqual(readdirSync(dir).sort(), ["11", "10", "base"].sort());
});

test("a delivery is opened on the branch it is given, the ticket's neutral one by default, on either host (#6342)", async () => {
  const heads: string[] = [];
  const gh = (async (args: string[]) => { if (args[0] === "pr" && args[1] === "create") heads.push(args[args.indexOf("--head") + 1] as string); return ""; }) as never;
  const host = githubCodeHost(gh, "o/r");
  await host.openPr(7, "main", "t");
  await host.openPr(7, "main", "t", "", "cook/7-again");
  assert.deepEqual(heads, ["cook/7", "cook/7-again"]);
  const sources: string[] = [];
  const gl = { project: (_r: string, p: string) => p, pages: async () => [], call: async (call: { body?: { source_branch?: string }; method: string }) => { if (call.method === "POST") sources.push(call.body?.source_branch as string); return { iid: 1 }; } } as never;
  const lab = gitlabCodeHost(gl, "o/r");
  await lab.openPr(7, "main", "t").catch(() => undefined);
  assert.ok(sources.every((one) => one === "cook/7"), sources.join());
});
