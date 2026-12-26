import { LEGACY_SUFFIX, commitLeftovers } from "./ticket-repo.ts";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { attempt, readText, type Git } from "../shared/index.ts";
import type { TicketSandbox } from "./ticket-cook.ts";
import { fetchTicket, isSafeBranch } from "./ticket-fetch.ts";
import { quietFolder, type Quiet } from "./ticket-quiet.ts";

export type MoveTickets = {
  sandbox: TicketSandbox;
  worktrees: string;
  clone: string;
  git: Git;
  parked: (ticket: number) => Promise<boolean>;
  busy?: number[];
  park: (ticket: number, reason: string) => Promise<void>;
  log: (line: string) => void;
  quiet?: Quiet;
};

const isWorktree = (folder: string): boolean => attempt(() => lstatSync(join(folder, ".git")).isFile(), false);

function ownGitdir(folder: string, clone: string): string {
  const found = /^gitdir: (.+)$/m.exec(readFileSync(join(folder, ".git"), "utf8"));
  const target = found?.[1] === undefined ? "" : resolve(folder, found[1].trim());
  const real = attempt(() => realpathSync.native(target), target);
  if (dirname(real) !== join(realpathSync.native(clone), ".git", "worktrees")) throw new Error(`its .git names ${target || "nothing"}, not a worktree of the clone`);
  return real;
}

const BUSY = ["EBUSY", "EPERM", "EACCES"];
const namesIn = (folder: string): string[] => attempt(() => readdirSync(folder), []);
const tryRename = (from: string, to: string): boolean => {
  try { renameSync(from, to); return true; } catch (error) { if (BUSY.includes((error as NodeJS.ErrnoException).code ?? "")) return false; throw error; }
};

async function standalone(git: Git, clone: string, folder: string, admin: string): Promise<string> {
  const branch = /^ref: refs\/heads\/(.+)$/.exec(readFileSync(join(admin, "HEAD"), "utf8").trim())?.[1] ?? "";
  if (!isSafeBranch(branch)) throw new Error(`its HEAD names ${JSON.stringify(branch || "no branch")}, not a branch the kitchen takes`);
  const commit = (await git(clone, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`])).trim();
  const objects = resolve(clone, (await git(clone, ["rev-parse", "--git-common-dir"])).trim(), "objects");
  const own = join(folder, ".git");
  const index = lstatSync(join(admin, "index"), { throwIfNoEntry: false })?.isFile() === true ? readFileSync(join(admin, "index")) : null;
  rmSync(own);
  mkdirSync(join(own, "objects", "info"), { recursive: true });
  mkdirSync(join(own, "refs", "heads", dirname(branch)), { recursive: true });
  writeFileSync(join(own, "objects", "info", "alternates"), `${objects}\n`);
  writeFileSync(join(own, "HEAD"), `ref: refs/heads/${branch}\n`);
  writeFileSync(join(own, "refs", "heads", branch), `${commit}\n`);
  if (index !== null) writeFileSync(join(own, "index"), index);
  return branch;
}

const existsLink = (folder: string) => readText(join(folder, ".git"), null);

function restoreLink(folder: string, link: string | null): void {
  if (link !== null && lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() === true && !isWorktree(folder)) { rmSync(join(folder, ".git"), { recursive: true, force: true }); writeFileSync(join(folder, ".git"), link); }
}

export async function moveTicketsToRepositories(options: MoveTickets): Promise<number[]> {
  const { worktrees, clone, git, sandbox, log } = options, quiet = options.quiet ?? quietFolder();
  const moved: number[] = [];
  for (const name of namesIn(worktrees)) {
    const found = new RegExp(`^(\\d+)(?:${LEGACY_SUFFIX})?$`).exec(name);
    const folder = join(worktrees, name);
    if (found === null || !isWorktree(folder)) continue;
    const n = Number(found[1]);
    if (options.busy?.includes(n) || (await options.parked(n))) continue;
    const link = existsLink(folder);
    try {
      try { await quiet(folder); } catch (error) { log(`#${n} ${(error as Error).message}: moved at a later turn`); continue; }
      const branch = await standalone(git, clone, folder, ownGitdir(folder, clone));
      const who = ["-c", `user.name=${(await git(clone, ["config", "user.name"]).catch(() => "")).trim() || "Brigade"}`, "-c", `user.email=${(await git(clone, ["config", "user.email"]).catch(() => "")).trim() || "brigade@localhost"}`];
      await commitLeftovers({ folder, run: (cwd, args, input) => sandbox.write(cwd, [...who, ...args], input) }, n, log);
      await fetchTicket(git, sandbox.uploadPack(folder), clone, folder, branch, n);
      const aside = join(worktrees, `${name}.moved`);
      rmSync(aside, { recursive: true, force: true });
      if (!tryRename(folder, aside)) { restoreLink(folder, link); log(`#${n} its folder is still in use: moved at a later turn`); continue; }
      await git(clone, ["worktree", "prune"]);
      moved.push(n);
      log(`#${n} moved from a worktree to a ticket repository: its work is under the kitchen's reference, the old folder is ${aside}`);
    } catch (error) {
      restoreLink(folder, link);
      const reason = `the update could not move this ticket's worktree to its own repository: ${(error as Error).message}`;
      log(`#${n} ${reason}`);
      await options.park(n, reason).catch((failure: Error) => log(`#${n} could not be parked — ${failure.message}`));
    }
  }
  return moved;
}

export async function moveAtStart(options: Omit<MoveTickets, "parked" | "park">, issues: { number: number; labels: string[] }[], act: { labels: (n: number, add: string[], remove: string[]) => Promise<unknown>; comment: (n: number, body: string) => Promise<unknown> }, mask: (text: string) => string): Promise<boolean> {
  return moveTicketsToRepositories({
    ...options,
    parked: async (n) => issues.find((one) => one.number === n)?.labels.includes("parked") === true,
    park: async (n, reason) => { await act.labels(n, ["parked"], ["taken", "in-pass"]); await act.comment(n, `Parked for the supervisor: ${mask(reason)}`); },
  }).then(() => !namesIn(options.worktrees).some((name) => new RegExp(`^\\d+(?:${LEGACY_SUFFIX})?$`).test(name) && isWorktree(join(options.worktrees, name))), (error: Error) => (options.log(`the tickets in worktrees could not be moved — ${error.message}`), false));
}
