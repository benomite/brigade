import type { Git } from "../shared/index.ts";

export async function startEmptyBase(git: Git, clone: string, base: string, who: readonly string[]): Promise<string> {
  if ((await git(clone, ["ls-remote", "--heads", "origin"])).trim() !== "") throw new Error(`its base branch "${base}" does not exist on the repository: the project's base branch is wrong`);
  const tree = (await git(clone, ["mktree"], "")).trim();
  const commit = (await git(clone, [...who, "commit-tree", tree, "-m", "Start the repository\n\nAn empty first commit, so that the first ticket can be delivered as a pull request."])).trim();
  await git(clone, ["push", "--quiet", "origin", `${commit}:refs/heads/${base}`]);
  await git(clone, ["fetch", "--quiet", "origin"]);
  return commit;
}
