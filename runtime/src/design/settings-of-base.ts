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
  let current: KitchenSettings | null = null, told = "";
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

// Whether `head` changes `.brigade/kitchen.json` against the base: the delivery that can repair a file the kitchen cannot read.
// The clone fetches first: a head pushed since its last fetch is unknown to it, and the diff would fail, holding the pass for ever (#6190).
export async function changesSettings(git: Git, clone: string, base: string, head: string): Promise<boolean> {
  try { await git(clone, ["fetch", "--quiet", "origin"]); return (await git(clone, ["diff", "--name-only", "--no-renames", "-z", `origin/${base}...${head}`])).split("\0").includes(".brigade/kitchen.json"); } catch { return false; }
}

// Said once on a ticket whose pass waits for an unreadable kitchen.json, for the chef and the supervisor who read the ticket.
export async function saySettingsHold(comments: (n: number) => Promise<string[]>, comment: (n: number, body: string, marker: string) => Promise<unknown>, n: number): Promise<void> {
  const marker = "<!-- kitchen-settings-unreadable -->";
  if ((await comments(n)).some((body) => body.includes(marker))) return;
  await comment(n, "The pass waits: `.brigade/kitchen.json` cannot be read on the base branch, so nothing is judged or merged until it is fixed (a delivery that changes that file is judged anyway).", `\n\n${marker}`);
}
