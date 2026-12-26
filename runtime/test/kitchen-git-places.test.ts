// The rule of "One repository per ticket" (#5222): over a whole ticket cycle (prepare, cook, end, delivery, pass, repair), the
// kitchen's unsandboxed git never runs with a folder an agent can write as `cwd` or `--git-dir`: only in the clone.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, isAbsolute } from "node:path";
import { test } from "node:test";
import { reviewRepos } from "../src/repositories/review-repo.ts";
import { ticketCooks } from "../src/repositories/ticket-cook.ts";
import { ticketRef } from "../src/repositories/ticket-fetch.ts";
import { gitCli, type Git } from "../src/shared/worktree-git.ts";
import { plainGit } from "./support/plain-kitchen.ts";
import { ENV_GIT } from "./outils.ts";

const sh = (cwd: string, ...args: string[]) => plainGit(cwd, ["-c", "user.name=t", "-c", "user.email=t@t", ...args]);

test("over a whole ticket cycle, the kitchen's git runs in the clone only, never in an agent's folder nor with its --git-dir (#5222)", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "git-places-")));
  const origin = join(root, "origin.git"), clone = join(root, "depot"), worktrees = join(root, "wt"), seed = join(root, "seed");
  await sh(root, "init", "-q", "--bare", "-b", "main", origin);
  await sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  await sh(clone, "add", "-A"); await sh(clone, "commit", "-qm", "init"); await sh(clone, "push", "-q", "origin", "HEAD:main");
  mkdirSync(worktrees);

  const real = gitCli(ENV_GIT, clone), seen: Array<{ cwd: string; args: string[] }> = [];
  const git: Git = (cwd, args, input, bytes) => (seen.push({ cwd, args }), real(cwd, args, input, bytes));
  // The agents' side: git in a ticket's folder is the sandboxed runner's, so it is no concern of the kitchen's.
  const sandbox = { write: plainGit, read: plainGit, uploadPack: () => ["git", "upload-pack"] };
  const cooks = ticketCooks({ clone, worktrees, git, sandbox, log: () => {} });

  // Prepare, cook, end.
  const folder = await cooks.prepare(1, "cook/1", "main");
  writeFileSync(join(folder, "work.txt"), "w\n");
  await sh(folder, "add", "-A"); await sh(folder, "commit", "-qm", "work");
  writeFileSync(join(folder, "left.txt"), "l\n");
  const delivery = await cooks.finish(1, "cook/1", "main");
  assert.equal(delivery.kind, "read");
  // Delivery: the head the clone has, and the branch pushed.
  const head = await cooks.headOf(folder);
  await git(clone, ["push", "--quiet", "origin", `${head}:refs/heads/cook/1`]);
  assert.equal((await plainGit(clone, ["rev-parse", ticketRef(1)])).trim(), head);
  // Pass: a repository of its own for the review, and the kitchen's folder for the base.
  const reviews = reviewRepos({ git, clone, worktrees, headOf: cooks.headOf });
  const review = await reviews.open(1, "cook/1");
  assert.equal(await reviews.head(review), head);
  reviews.close(review);
  // Repair: the base moved, the ticket takes it in and is pushed from the clone.
  await sh(root, "clone", "-q", origin, seed);
  writeFileSync(join(seed, "base.txt"), "b\n");
  await sh(seed, "add", "-A"); await sh(seed, "commit", "-qm", "base moved"); await sh(seed, "push", "-q", "origin", "HEAD:main");
  await cooks.mergeIn(1, "main", "cook/1");
  assert.match(await plainGit(clone, ["ls-tree", "--name-only", "refs/remotes/origin/cook/1"]).catch(() => ""), /^a\.txt\n/);
  await cooks.remove(1);

  assert.ok(seen.length > 10, "the cycle ran git");
  const agents = (path: string) => { const inside = relative(worktrees, path); return !inside.startsWith("..") && !isAbsolute(inside); };
  for (const { cwd, args } of seen) {
    assert.equal(cwd, clone, `git ${args.join(" ")} ran in ${cwd}`);
    assert.equal(agents(cwd), false);
    for (const arg of args) assert.doesNotMatch(arg, /^(--git-dir|--work-tree|-C$)/, `git ${args.join(" ")}`);
  }
});
