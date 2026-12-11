// A project whose repository has no commit yet (#5611): its base branch gets one empty commit, pushed by the kitchen's git from the
// clone, so a first ticket has a branch to grow from and its pull request a base to go into. Only a repository with no branch at
// all is started: one whose base branch is missing beside others is a setting to fix, said in plain words, never written over.
import type { Git } from "./worktree-git.ts";

// The commit `origin/<base>` names once started; `who`: the `-c user.name=… -c user.email=…` the kitchen signs with.
export async function startEmptyBase(git: Git, clone: string, base: string, who: readonly string[]): Promise<string> {
  if ((await git(clone, ["ls-remote", "--heads", "origin"])).trim() !== "") throw new Error(`its base branch "${base}" does not exist on the repository: the project's base branch is wrong`);
  const tree = (await git(clone, ["mktree"], "")).trim();
  const commit = (await git(clone, [...who, "commit-tree", tree, "-m", "Start the repository\n\nAn empty first commit, so that the first ticket can be delivered as a pull request."])).trim();
  await git(clone, ["push", "--quiet", "origin", `${commit}:refs/heads/${base}`]);
  await git(clone, ["fetch", "--quiet", "origin"]);
  return commit;
}
