import { unlessTimedOut, type Git } from "../../worktree-git.ts";

// The base brought into an epic's branch, in a throwaway worktree `wt` of the clone. Pushed when it merges clean (unless `push` is false), with the commit it made; the conflicting files when it does not (the merge is aborted).
export async function bringBaseIn(git: Git, clone: string, wt: string, branch: string, base: string, push = true): Promise<{ sha: string } | { files: string[] }> {
  try {
    await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
    await git(clone, ["worktree", "add", "--force", "--detach", wt, `origin/${branch}`]);
    if (await git(wt, ["merge", "--no-ff", "--no-edit", `origin/${base}`]).then(() => true, unlessTimedOut(() => false))) {
      if (push) await git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
      return { sha: (await git(wt, ["rev-parse", "HEAD"])).trim() };
    }
    const files = (await git(wt, ["diff", "--name-only", "--diff-filter=U"])).split("\n").filter(Boolean);
    await git(wt, ["merge", "--abort"]).catch(() => "");
    return { files };
  } finally {
    await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
  }
}
