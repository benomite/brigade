import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile, gitLimits, strict, type Git } from "../shared/index.ts";
import { LEGACY_SUFFIX, createTicketRepo } from "./ticket-repo.ts";

const fresh: Git = async (cwd, args) => (await promisify(execFile)("git", ["-C", cwd, ...args], {
  env: strict({ PATH: process.env.PATH, LANG: "C", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }), timeout: gitLimits().local,
})).stdout;

export function reviewRepos({ git, clone, worktrees, headOf }: { git: Git; clone: string; worktrees: string; headOf?: (folder: string) => Promise<string> }) {
  const folderOf = (issue: number) => join(worktrees, `review-${issue}`);
  const kitchen = join(worktrees, "base"), legacyKitchen = join(worktrees, `base${LEGACY_SUFFIX}`);
  const remove = (folder: string) => rmSync(folder, { recursive: true, force: true });
  const commitFile = (folder: string) => `${folder}.commit`;
  return {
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
    async head(folder: string): Promise<string> {
      try { return readFileSync(commitFile(folder), "utf8").trim(); } catch { return (await (headOf ?? ((dir) => git(dir, ["rev-parse", "HEAD"])))(folder)).trim(); }
    },
    close(folder: string): void {
      const issue = new RegExp(`^review-(\\d+)(?:${LEGACY_SUFFIX})?$`).exec(relative(worktrees, resolve(folder)))?.[1];
      if (dirname(resolve(folder)) === resolve(worktrees) && issue !== undefined) for (const one of [folder, commitFile(folder)]) remove(one);
    },
    async kitchenFolder(branch: string): Promise<string> {
      remove(kitchen), remove(legacyKitchen);
      await git(clone, ["worktree", "prune"]);
      await git(clone, ["worktree", "add", "--quiet", "--detach", kitchen, `refs/remotes/origin/${branch}`]);
      return kitchen;
    },
  };
}
