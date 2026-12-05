// Tickets in progress move from worktrees of the clone to ticket repositories (#5221, design "Moving tickets in progress").
// Each `<worktrees>/<n>-github` whose `.git` is still a file is taken one last time through the sandboxed path: the kitchen
// copies the worktree's HEAD and index into a repository of its own in the folder (files only, no git), then the sandboxed
// runner commits and the fetch of #5217 reads the folder through the sandboxed `upload-pack` into the kitchen-only reference.
// The kitchen's own git never runs in the folder. The folder is moved aside, and unregistered from the clone;
// the ticket's next prepare makes its repository from the fetched commit. A ticket that cannot be moved is parked with its
// reason and keeps its folder. Kitchen-only worktrees (`epic-<n>`) are not `<n>-github` and are never looked at.
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { TicketSandbox } from "./ticket-cook.ts";
import { fetchTicket, isSafeBranch } from "./ticket-fetch.ts";
import { commitLeftovers } from "./ticket-repo.ts";
import { quietFolder, type Quiet } from "./ticket-quiet.ts";
import type { Git } from "./worktree-git.ts";

export type MoveTickets = {
  // The platform's sandbox (bwrap or Seatbelt) that every git step of a ticket runs in, here as for a ticket repository.
  sandbox: TicketSandbox;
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
  quiet?: Quiet;
};

const isWorktree = (folder: string): boolean => { try { return lstatSync(join(folder, ".git")).isFile(); } catch { return false; } };

// An old worktree's `.git` file must name an administrative folder of the clone: a file that names anything else (another
// ticket's repository, the clone itself) would make the kitchen's git commit there.
function ownGitdir(folder: string, clone: string): string {
  const found = /^gitdir: (.+)$/m.exec(readFileSync(join(folder, ".git"), "utf8"));
  const target = found?.[1] === undefined ? "" : resolve(folder, found[1].trim());
  const real = (() => { try { return realpathSync.native(target); } catch { return target; } })();
  if (dirname(real) !== join(realpathSync.native(clone), ".git", "worktrees")) throw new Error(`its .git names ${target || "nothing"}, not a worktree of the clone`);
  return real;
}

const BUSY = ["EBUSY", "EPERM", "EACCES"];
const tryRename = (from: string, to: string): boolean => {
  try { renameSync(from, to); return true; } catch (error) { if (BUSY.includes((error as NodeJS.ErrnoException).code ?? "")) return false; throw error; }
};

// The old worktree becomes a repository of its own, by files alone (the kitchen's git never runs in the folder): its objects are
// the clone's (alternates), its branch is the commit the clone holds, its index is the worktree's. Returns the branch. The sandboxed
// git is the first program to read what the folder holds.
async function standalone(git: Git, clone: string, folder: string, admin: string): Promise<string> {
  const head = /^ref: refs\/heads\/(.+)$/.exec(readFileSync(join(admin, "HEAD"), "utf8").trim());
  const branch = head?.[1] ?? "";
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

const existsLink = (folder: string): string | null => { try { return readFileSync(join(folder, ".git"), "utf8"); } catch { return null; } };

// A folder kept is a worktree as it was: its `.git` file comes back.
function restoreLink(folder: string, link: string | null): void {
  if (link !== null && lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() === true && !isWorktree(folder)) { rmSync(join(folder, ".git"), { recursive: true, force: true }); writeFileSync(join(folder, ".git"), link); }
}

// The tickets moved. Never throws for one ticket: it is parked and the next is tried.
export async function moveTicketsToRepositories(options: MoveTickets): Promise<number[]> {
  const { worktrees, clone, git, sandbox, log } = options, quiet = options.quiet ?? quietFolder();
  const names = (() => { try { return readdirSync(worktrees); } catch { return []; } })();
  const moved: number[] = [];
  for (const name of names) {
    const found = /^(\d+)-github$/.exec(name);
    const folder = join(worktrees, name);
    if (found === null || !isWorktree(folder)) continue;
    const n = Number(found[1]);
    if (options.busy?.includes(n) || (await options.parked(n))) continue;
    const link = existsLink(folder);
    try {
      // No process of a cook still runs in the folder when the kitchen writes in it.
      try { await quiet(folder); } catch (error) { log(`#${n} ${(error as Error).message}: moved at a later turn`); continue; }
      const branch = await standalone(git, clone, folder, ownGitdir(folder, clone));
      // The sandbox has no account: the commit is signed as the kitchen's git would sign it.
      const who = ["-c", `user.name=${(await git(clone, ["config", "user.name"]).catch(() => "")).trim() || "Brigade"}`, "-c", `user.email=${(await git(clone, ["config", "user.email"]).catch(() => "")).trim() || "brigade@localhost"}`];
      await commitLeftovers({ folder, run: (cwd, args, input) => sandbox.write(cwd, [...who, ...args], input) }, n, log);
      await fetchTicket(git, sandbox.uploadPack(folder), clone, folder, branch, n);
      const aside = join(worktrees, `${name}.moved`);
      rmSync(aside, { recursive: true, force: true });
      // A folder some process still holds (Windows keeps one as the current directory of a process that has just ended) is
      // not an unreadable worktree: it stays, with its work, and the next turn moves it.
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

// The station's start: tickets already labelled `parked` are left alone, a ticket that cannot be moved is parked with its reason.
// False when the step itself failed or a ticket's folder is still a worktree (a cook running there, or a parked ticket):
// it is tried again next turn, and it changes nothing the second time.
export async function moveAtStart(options: Omit<MoveTickets, "parked" | "park">, issues: { number: number; labels: string[] }[], act: { labels: (n: number, add: string[], remove: string[]) => Promise<unknown>; comment: (n: number, body: string) => Promise<unknown> }, mask: (text: string) => string): Promise<boolean> {
  return moveTicketsToRepositories({
    ...options,
    parked: async (n) => issues.find((one) => one.number === n)?.labels.includes("parked") === true,
    park: async (n, reason) => { await act.labels(n, ["parked"], ["taken", "in-pass"]); await act.comment(n, `Parked for the supervisor: ${mask(reason)}`); },
  }).then(() => !(() => { try { return readdirSync(options.worktrees); } catch { return []; } })().some((name) => /^\d+-github$/.test(name) && isWorktree(join(options.worktrees, name))), (error: Error) => (options.log(`the tickets in worktrees could not be moved — ${error.message}`), false));
}
