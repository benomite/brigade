import type { AllowedEngines } from "../engine/index.ts";
import { readSettings, type KitchenSettings, type Git, timedOut } from "../shared/index.ts";

export async function settingsOfBase(git: Git, clone: string, base: string): Promise<KitchenSettings | { unreadable: string }> {
  try {
    const listing = await git(clone, ["ls-tree", `origin/${base}`, ".brigade/kitchen.json"]);
    return readSettings(listing.trim() === "" ? null : await git(clone, ["show", `origin/${base}:.brigade/kitchen.json`]));
  } catch (error) {
    if (timedOut(error)) throw error;
    return { unreadable: `.brigade/kitchen.json cannot be read from origin/${base}: ${(error as Error).message}` };
  }
}

export function watchSettings(git: Git, clone: string, base: string, say: (line: string) => void) {
  let latest: Awaited<ReturnType<typeof settingsOfBase>> | null = null, told = "", engines: AllowedEngines = { problem: "`.brigade/kitchen.json` has not been read yet: the project's agents wait until it is" };
  return {
    settings: () => (latest === null || "unreadable" in latest ? null : latest),
    unreadable: () => (latest !== null && "unreadable" in latest ? latest.unreadable : null),
    engines: (): AllowedEngines => engines,
    async read() {
      const read = (latest = await settingsOfBase(git, clone, base));
      if (!("unreadable" in read)) engines = read.engines;
      const problem = "unreadable" in read ? `${read.unreadable}: nothing merges until it is fixed` : (read.warning ?? "");
      if (problem !== told && problem !== "") say(problem);
      told = problem;
    },
  };
}

export async function changesSettings(git: Git, clone: string, base: string, head: string): Promise<boolean> {
  try { await git(clone, ["fetch", "--quiet", "origin"]); return (await git(clone, ["diff", "--name-only", "--no-renames", "-z", `origin/${base}...${head}`])).split("\0").includes(".brigade/kitchen.json"); } catch { return false; }
}

export async function saySettingsHold(comments: (n: number) => Promise<string[]>, comment: (n: number, body: string, marker: string) => Promise<unknown>, n: number): Promise<void> {
  const marker = "<!-- kitchen-settings-unreadable -->";
  if ((await comments(n)).some((body) => body.includes(marker))) return;
  await comment(n, "The pass waits: `.brigade/kitchen.json` cannot be read on the base branch, so nothing is judged or merged until it is fixed (a delivery that changes that file is judged anyway).", `\n\n${marker}`);
}
