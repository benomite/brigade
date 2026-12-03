// Tickets in progress move from worktrees of the clone to ticket repositories (#5221, design "Moving tickets in progress").
// Each `<worktrees>/<n>-github` whose `.git` is still a file is taken one last time through the sandboxed path (a commit by
// the sandboxed runner, then the fetch of #5217 into the kitchen-only reference), moved aside, and unregistered from the clone;
// the ticket's next prepare makes its repository from the fetched commit. A ticket that cannot be moved is parked with its
// reason and keeps its folder. Kitchen-only worktrees (`epic-<n>`) are not `<n>-github` and are never looked at.
import { lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fetchTicket, type UploadPack } from "./ticket-fetch.ts";
import { commitLeftovers } from "./ticket-repo.ts";
import type { Git } from "./worktree-git.ts";

// What the station gives its kitchen: the sandboxed runner for an old worktree, and the sandboxed `upload-pack` that reads it
// (in bwrap: no network, read-only).
export type MoveWiring = { run: Git; uploadPack: UploadPack };

export type MoveTickets = MoveWiring & {
  worktrees: string;
  clone: string;
  // The kitchen's git: it runs in the clone only.
  git: Git;
  // True for a ticket already labelled `parked`: it was tried and is left alone.
  parked: (ticket: number) => Promise<boolean>;
  // Tickets with a run still going: their folder is left until the run's end is read.
  busy?: number[];
  park: (ticket: number, reason: string) => Promise<void>;
  log: (line: string) => void;
};

const isWorktree = (folder: string): boolean => { try { return lstatSync(join(folder, ".git")).isFile(); } catch { return false; } };

// An old worktree's `.git` file must name an administrative folder of the clone: a file that names anything else (another
// ticket's repository, the clone itself) would make the kitchen's git commit there.
function ownGitdir(folder: string, clone: string): void {
  const found = /^gitdir: (.+)$/m.exec(readFileSync(join(folder, ".git"), "utf8"));
  const target = found?.[1] === undefined ? "" : resolve(folder, found[1].trim());
  const real = (() => { try { return realpathSync.native(target); } catch { return target; } })();
  if (dirname(real) !== join(realpathSync.native(clone), ".git", "worktrees")) throw new Error(`its .git names ${target || "nothing"}, not a worktree of the clone`);
}

const BUSY = ["EBUSY", "EPERM", "EACCES"];
const tryRename = (from: string, to: string): boolean => {
  try { renameSync(from, to); return true; } catch (error) { if (BUSY.includes((error as NodeJS.ErrnoException).code ?? "")) return false; throw error; }
};

// The tickets moved. Never throws for one ticket: it is parked and the next is tried.
export async function moveTicketsToRepositories(options: MoveTickets): Promise<number[]> {
  const { worktrees, clone, git, run, uploadPack, log } = options;
  const names = (() => { try { return readdirSync(worktrees); } catch { return []; } })();
  const moved: number[] = [];
  for (const name of names) {
    const found = /^(\d+)-github$/.exec(name);
    const folder = join(worktrees, name);
    if (found === null || !isWorktree(folder)) continue;
    const n = Number(found[1]);
    if (options.busy?.includes(n) || (await options.parked(n))) continue;
    try {
      ownGitdir(folder, clone);
      const branch = (await run(folder, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
      await commitLeftovers({ folder, run }, n, log);
      await fetchTicket(git, uploadPack, clone, folder, branch, n);
      const aside = join(worktrees, `${name}.moved`);
      rmSync(aside, { recursive: true, force: true });
      // A folder some process still holds (Windows keeps one as the current directory of a process that has just ended) is
      // not an unreadable worktree: it stays, with its work, and the next turn moves it.
      if (!tryRename(folder, aside)) { log(`#${n} its folder is still in use: moved at a later turn`); continue; }
      await git(clone, ["worktree", "prune"]);
      moved.push(n);
      log(`#${n} moved from a worktree to a ticket repository: its work is under the kitchen's reference, the old folder is ${aside}`);
    } catch (error) {
      const reason = `the update could not move this ticket's worktree to its own repository: ${(error as Error).message}`;
      log(`#${n} ${reason}`);
      await options.park(n, reason).catch((failure: Error) => log(`#${n} could not be parked — ${failure.message}`));
    }
  }
  return moved;
}

// The station's start: tickets already labelled `parked` are left alone, a ticket that cannot be moved is parked with its reason.
// False when the step itself failed or a ticket's folder is still a worktree (a cook running there, or a parked ticket):
// it is tried again next turn, and it changes nothing the second time.
export async function moveAtStart(options: Omit<MoveTickets, "parked" | "park">, issues: { number: number; labels: string[] }[], act: { labels: (n: number, add: string[], remove: string[]) => Promise<unknown>; comment: (n: number, body: string) => Promise<unknown> }, mask: (text: string) => string): Promise<boolean> {
  return moveTicketsToRepositories({
    ...options,
    parked: async (n) => issues.find((one) => one.number === n)?.labels.includes("parked") === true,
    park: async (n, reason) => { await act.labels(n, ["parked"], ["taken", "in-pass"]); await act.comment(n, `Parked for the supervisor: ${mask(reason)}`); },
  }).then(() => !readdirSync(options.worktrees).some((name) => /^\d+-github$/.test(name) && isWorktree(join(options.worktrees, name))), (error: Error) => (options.log(`the tickets in worktrees could not be moved — ${error.message}`), false));
}
