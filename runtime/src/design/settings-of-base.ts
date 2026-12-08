// The project's `.brigade/kitchen.json` on its base branch. Missing from the base (an empty `git ls-tree`) is `null`, so the defaults;
// a Git command that fails, or a file that cannot be read, is `unreadable`: nothing merges, and the reason is logged once, not at every turn.
import { readSettings, type KitchenSettings } from "../shared/design/review-file.ts";
import type { Git } from "../kitchen/kitchen.ts";
import { timedOut } from "../worktree-git.ts";

export async function settingsOfBase(git: Git, clone: string, base: string): Promise<KitchenSettings | { unreadable: string }> {
  try {
    const listing = await git(clone, ["ls-tree", `origin/${base}`, ".brigade/kitchen.json"]);
    return readSettings(listing.trim() === "" ? null : await git(clone, ["show", `origin/${base}:.brigade/kitchen.json`]));
  } catch (error) {
    // A read stopped at its limit says nothing of the file: the turn fails, the settings stay.
    if (timedOut(error)) throw error;
    return { unreadable: `.brigade/kitchen.json cannot be read from origin/${base}: ${(error as Error).message}` };
  }
}

export function watchSettings(git: Git, clone: string, base: string, say: (line: string) => void) {
  let current: KitchenSettings | null = null;
  let told = "";
  return {
    settings: () => current,
    // Read before each turn.
    async read() {
      const read = await settingsOfBase(git, clone, base);
      current = "unreadable" in read ? null : read;
      const problem = "unreadable" in read ? `${read.unreadable}: nothing merges until it is fixed` : (read.warning ?? "");
      if (problem !== told && problem !== "") say(problem);
      told = problem;
    },
  };
}
