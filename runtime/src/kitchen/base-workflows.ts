// The workflow files of the base branch, as the station's own clone has them: `origin/<base>` through git, and when git cannot
// answer (ownership, a missing ref, a stopped command) the files of the clone's checkout, which the kitchen keeps equal to it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { attempt } from "../read-json.ts";
import type { Git } from "../worktree-git.ts";
import type { LocalFiles } from "../code-host/github/head-runs.ts";

const DIR = ".github/workflows";

export const baseWorkflowFiles = (git: Git, clone: string, base: string): LocalFiles => ({
  list: async () => {
    const viaGit = (await git(clone, ["ls-tree", "--name-only", `origin/${base}`, `${DIR}/`]).catch(() => "")).split("\n").map((line) => line.trim()).filter(Boolean);
    return viaGit.length > 0 ? viaGit : attempt(() => readdirSync(join(clone, DIR)).map((name) => `${DIR}/${name}`), []);
  },
  read: (path) => git(clone, ["show", `origin/${base}:${path}`]).catch(() => readFileSync(join(clone, path), "utf8")),
});
