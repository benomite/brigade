// The repository a pass judges in (#5219, design "One repository per ticket"): made fresh, with `ticket-repo.ts`, at exactly the
// commit judged (the pushed branch, whatever the cook's folder holds), in a folder of its own that is never the cook's, mounted
// read-only for the pass, and removed when the review ends. The kitchen's merge of the base before a red CI is read again goes in
// another folder, a worktree of the clone no agent ever runs in.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "./sans-invite.ts";
import { createTicketRepo } from "./ticket-repo.ts";
import { gitLimits, type Git } from "./worktree-git.ts";

// Git in a folder just made, where no agent has been: no system or user configuration, no hook, no file watcher, no submodule.
// The kitchen's `gitCli` only runs in the clone's worktrees, so this one makes the review repository's few first steps.
const fresh: Git = async (cwd, args) => (await promisify(execFile)("git", ["-C", cwd, "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "submodule.recurse=false", ...args], {
  env: { PATH: process.env.PATH, LANG: "C", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }, timeout: gitLimits().local,
})).stdout;

export function reviewRepos({ git, clone, worktrees, headOf }: { git: Git; clone: string; worktrees: string; headOf?: (folder: string) => Promise<string> }) {
  const folderOf = (issue: number) => join(worktrees, `review-${issue}-github`);
  const kitchenOf = (issue: number) => join(worktrees, `base-${issue}-github`);
  const remove = (folder: string) => rmSync(folder, { recursive: true, force: true });
  // The commit a review folder was made at, kept beside it: the kitchen's git never runs in it.
  const commitFile = (folder: string) => `${folder}.commit`;
  return {
    // A new repository at the commit `origin/<branch>` names now, its folder emptied first. Returns the folder.
    async open(issue: number, branch: string): Promise<string> {
      await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
      const commit = (await git(clone, ["rev-parse", "--verify", `refs/remotes/origin/${branch}^{commit}`])).trim(), folder = folderOf(issue);
      remove(folder);
      mkdirSync(folder, { recursive: true });
      try {
        await createTicketRepo((cwd, args) => (cwd === folder ? fresh(cwd, args) : git(cwd, args)), fresh, clone, folder, branch, commit);
        writeFileSync(commitFile(folder), commit);
      } catch (error) {
        remove(folder);
        remove(commitFile(folder));
        throw error;
      }
      return folder;
    },
    // The commit judged in `folder`: the one its review repository was made at. Any other folder (a cook's) is a worktree: git reads its head.
    async head(folder: string): Promise<string> {
      try { return readFileSync(commitFile(folder), "utf8").trim(); } catch { return (await (headOf ?? ((dir) => git(dir, ["rev-parse", "HEAD"])))(folder)).trim(); }
    },
    // Removes a review folder when the run ended in one; any other folder (a cook's) is left alone.
    close(folder: string): void {
      if (dirname(resolve(folder)) === resolve(worktrees) && /^review-\d+-github$/.test(relative(worktrees, resolve(folder)))) { remove(folder); remove(commitFile(folder)); }
    },
    // The kitchen's own folder on `origin/<branch>`, a detached worktree of the clone.
    async kitchenFolder(issue: number, branch: string): Promise<string> {
      const folder = kitchenOf(issue);
      await git(clone, ["worktree", "remove", "--force", folder]).catch(() => "");
      remove(folder);
      await git(clone, ["worktree", "prune"]);
      await git(clone, ["worktree", "add", "--quiet", "--detach", folder, `refs/remotes/origin/${branch}`]);
      return folder;
    },
  };
}
