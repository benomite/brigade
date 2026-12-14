// A ticket's repository of its own (design "One repository per ticket"): `<worktrees>/<n>-github` made in an empty
// folder from the project's clone, which it borrows the objects of (`objects/info/alternates`) instead of copying them.
// Only the creation uses the kitchen's own git, and it runs in the clone (`git init <folder>`), never in the folder; every
// other step goes through `run`, the sandboxed runner (a plain one in tests), so the kitchen's git never runs in a folder an
// agent can write to.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { timedOut, unlessTimedOut, type Git } from "./worktree-git.ts";

export type TicketRepo = { folder: string; run: Git };

// What `readDelivery` reads today: nothing left, work committed, or work left staged that could not be committed.
export type Leftovers = "nothing" | "committed" | "staged";

// The empty `folder` becomes a repository whose objects are the clone's, read and never written. With `target`, its
// `origin/<branch>` reference names the commit to bring in later. Then the ticket's branch is checked out at `commit`.
export async function createTicketRepo(
  kitchenGit: Git,
  run: Git,
  clone: string,
  folder: string,
  branch: string,
  commit: string,
  target?: { branch: string; commit: string },
): Promise<TicketRepo> {
  const objects = resolve(clone, (await kitchenGit(clone, ["rev-parse", "--git-common-dir"])).trim(), "objects");
  await kitchenGit(clone, ["init", "--quiet", "--template=", folder]);
  mkdirSync(join(folder, ".git", "objects", "info"), { recursive: true });
  writeFileSync(join(folder, ".git", "objects", "info", "alternates"), `${objects}\n`);
  const repo = { folder, run };
  if (target !== undefined) await run(folder, ["update-ref", `refs/remotes/origin/${target.branch}`, target.commit]);
  await run(folder, ["checkout", "--quiet", "--no-recurse-submodules", "-B", branch, commit]);
  return repo;
}

// Merges `origin/<target>`; a conflict stays in the folder for the cook, as in the worktree. Returns whether it merged.
export const bringInTarget = ({ folder, run }: TicketRepo, target: string): Promise<boolean> =>
  run(folder, ["merge", "--no-edit", `origin/${target}`]).then(() => true, unlessTimedOut(() => false));

// Commits what a cook left, with the message of `readDelivery`. A commit that fails is logged and the work stays staged.
export async function commitLeftovers({ folder, run }: TicketRepo, issue: number, log: (line: string) => void): Promise<Leftovers> {
  if ((await run(folder, ["status", "--porcelain"])).trim() === "") return "nothing";
  await run(folder, ["add", "-A"]);
  const message = `#${issue} — work left uncommitted by the cook`;
  // A signing or hook setting of the user's git must not keep finished work out of the delivery: one more try without them.
  await run(folder, ["commit", "--quiet", "--no-verify", "-m", message])
    .catch((error: Error) => { if (timedOut(error)) throw error; return run(folder, ["-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--no-verify", "-m", message]); })
    .catch((error: Error) => {
      if (timedOut(error)) throw error;
      log(`#${issue} the work its cook left was not committed — ${error.message}`);
    });
  return (await run(folder, ["diff", "--cached", "--name-only"])).trim() === "" ? "committed" : "staged";
}

export const resetTo = ({ folder, run }: TicketRepo, commit: string): Promise<string> => run(folder, ["reset", "--hard", "--quiet", commit]);

// The head, and how many commits it is ahead of `origin/<base>`.
export async function headAndAhead({ folder, run }: TicketRepo, base: string): Promise<{ head: string; ahead: number }> {
  const head = (await run(folder, ["rev-parse", "HEAD"])).trim();
  const ahead = (await run(folder, ["rev-list", "--count", `origin/${base}..HEAD`])).trim();
  if (!/^\d+$/.test(ahead)) throw new Error(`git rev-list --count origin/${base}..HEAD answered "${ahead.slice(0, 80)}", not a count`);
  return { head, ahead: Number(ahead) };
}
