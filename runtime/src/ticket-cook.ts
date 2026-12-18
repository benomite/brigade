// A cook's ticket repository, from its take to its delivery (design: docs/superpowers/specs/2026-12-02-ticket-repos-design.md).
// The kitchen's own git runs in the clone only; every step in a ticket's folder (bringing in the target, committing what a cook
// left, reading its head) goes through the sandboxed runner, and its work comes out by `ticket-fetch.ts`, into the clone.
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ticketRef, fetchTicket, type UploadPack } from "./ticket-fetch.ts";
import { bringInTarget, commitLeftovers, createTicketRepo, headAndAhead, resetTo } from "./ticket-repo.ts";
import { startEmptyBase } from "./empty-repository.ts";
import { ListingFailed, quietFolder, type Quiet } from "./ticket-quiet.ts";
import { timedOut, unlessTimedOut, type Git } from "./worktree-git.ts";

// `write`: git in a ticket's folder, writing only there; `read`: the same, writing nowhere; `uploadPack`: the program that
// serves the folder to the clone's fetch (`ticket-fetch.ts`), read-only. All three run in the agents' sandbox, with no network.
export type TicketSandbox = { write: Git; read: Git; uploadPack: (folder: string) => UploadPack };

// What a cook delivered: its commits fetched into the clone (`head` is there), work left staged that could not be committed, or
// work that could not be read, which is never "nothing delivered".
export type Delivery = { kind: "read"; ahead: number; head: string; left: boolean } | { kind: "staged" } | { kind: "unreadable"; reason: string };

// `base`: the integration branch, which every ticket repository holds as `origin/<base>` beside its target.
type Context = { clone: string; worktrees: string; git: Git; sandbox: TicketSandbox; log: (line: string) => void; quiet?: Quiet; base?: string };

export function ticketCooks({ clone, worktrees, git, sandbox, log, quiet = quietFolder(), base = "main" }: Context) {
  const folderOf = (n: number) => join(worktrees, `${n}-github`);
  const sha = (ref: string) => git(clone, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then((out) => out.trim(), unlessTimedOut(() => ""));
  // The sandbox has no account: what it commits is signed as the kitchen's git would sign it.
  const configured = (key: string, fallback: string) => git(clone, ["config", key]).then((out) => out.trim() || fallback, unlessTimedOut(() => fallback));
  // What a cook's folder left aside (`broken-<n>-github`: a ticket folder by name, so closing the ticket removes it).
  const asideOf = (n: number) => join(worktrees, `broken-${n}-github`);
  // A ticket repository git cannot read is never repaired in place: it is moved aside and made again by `prepare`.
  const unreadable = async (folder: string): Promise<boolean> => {
    if (!existsSync(folder) || readdirSync(folder).length === 0) return false;
    if (!existsSync(join(folder, ".git"))) return true;
    // An old worktree of the clone (its `.git` is a file) is the station's start to move or park, never to move aside here.
    if (lstatSync(join(folder, ".git")).isFile()) return false;
    return sandbox.read(folder, ["rev-parse", "--verify", "HEAD^{commit}"]).then(() => sandbox.read(folder, ["ls-files", "--stage"])).then(() => false, unlessTimedOut(() => true));
  };
  const signature = async () => ["-c", `user.name=${await configured("user.name", "Brigade")}`, "-c", `user.email=${await configured("user.email", "brigade@localhost")}`];
  const repo = async (n: number) => {
    const who = await signature();
    return { folder: folderOf(n), run: ((cwd, args, input) => sandbox.write(cwd, [...who, ...args], input)) as Git };
  };
  const descends = (commit: string, of: string) => git(clone, ["merge-base", "--is-ancestor", of, commit]).then(() => true, unlessTimedOut(() => false));
  // `origin/<branch>` of the ticket repository names what the clone has of it now.
  const point = async (n: number, branch: string): Promise<string> => {
    const commit = await sha(`refs/remotes/origin/${branch}`);
    if (commit !== "") await sandbox.write(folderOf(n), ["update-ref", `refs/remotes/origin/${branch}`, commit]);
    return commit;
  };

  // The ticket's repository, on its branch, with the target merged in (a conflict is left to the cook); for a review, exactly
  // the pushed delivery. Made from what the clone has fetched of the ticket, else its published branch, else the target.
  const prepare = async (n: number, branch: string, target: string, forReview = false): Promise<string> => {
    const folder = folderOf(n);
    await quiet(folder); // no process of an earlier run of the cook is left in its folder when the kitchen writes there
    await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
    const run = await repo(n);
    let targetAt = await sha(`refs/remotes/origin/${target}`);
    // A repository with no commit yet gets its first one on the base branch (empty-repository.ts).
    if (targetAt === "" && target === base && !forReview) targetAt = await startEmptyBase(git, clone, base, await signature());
    const baseAt = target === base ? "" : await sha(`refs/remotes/origin/${base}`), published = await sha(`refs/remotes/origin/${branch}`);
    if (await unreadable(folder)) {
      rmSync(asideOf(n), { recursive: true, force: true }), renameSync(folder, asideOf(n));
      log(`#${n} its repository could not be read: moved to ${asideOf(n)}, made again`);
    }
    if (!existsSync(join(folder, ".git"))) {
      mkdirSync(folder, { recursive: true });
      // What the chef's app committed on the published branch while the ticket was parked comes with it: the local copy is the start only if the branch has nothing more.
      const fetched = await sha(ticketRef(n)), ahead = fetched !== "" && published !== "" && (await descends(published, fetched));
      const start = forReview ? published : (ahead ? published : fetched) || published || targetAt;
      await createTicketRepo(git, run.run, clone, folder, branch, start, targetAt === "" ? undefined : { branch: target, commit: targetAt });
    } else {
      if (targetAt !== "") await sandbox.write(folder, ["update-ref", `refs/remotes/origin/${target}`, targetAt]);
      // The branch moved on the code host (files the chef sent while the ticket was parked): the folder takes it in, when it only adds to it.
      const at = (await sandbox.read(folder, ["rev-parse", "HEAD"])).trim();
      if (!forReview && published !== "" && published !== at && (await sha(at)) !== "" && (await descends(published, at))) await run.run(folder, ["merge", "--ff-only", "--quiet", published]).catch(unlessTimedOut(() => ""));
    }
    // The integration branch too, as of this try, so a ticket that merges it can: the folder has no remote to fetch it by.
    if (baseAt !== "") await sandbox.write(folder, ["update-ref", `refs/remotes/origin/${base}`, baseAt]);
    if (forReview) {
      if (published === "") throw new Error(`its branch ${branch} is not published: nothing to review`);
      await point(n, branch);
      await resetTo(run, `origin/${branch}`);
    } else await bringInTarget(run, target);
    return folder;
  };

  return {
    prepare,
    // Where the old folder is, if `prepare` moved one aside for this ticket; else "".
    aside: (n: number): string => (existsSync(asideOf(n)) ? asideOf(n) : ""),
    // A cook's end: what it left is committed, its commits are counted from `base`, and its head is fetched into the clone.
    async finish(n: number, branch: string, base: string): Promise<Delivery> {
      try {
        // The cook's run is over when it is read: a listing of the folder's processes that fails does not stop the reading.
        await quiet(folderOf(n)).catch((error) => { if (!(error instanceof ListingFailed)) throw error; log(`#${n} ${error.message}: its delivery is read all the same, its cook has ended`); });
        const run = await repo(n);
        const left = await commitLeftovers(run, n, log); if (left === "staged") return { kind: "staged" };
        await point(n, base);
        const { head, ahead } = await headAndAhead(run, base);
        if (ahead === 0) return { kind: "read", ahead, head, left: left === "committed" };
        // What the cook leaves at its head is what it delivers, whichever branch it is on.
        await run.run(run.folder, ["update-ref", `refs/heads/${branch}`, head]);
        return { kind: "read", ahead, head: await fetchTicket(git, sandbox.uploadPack(run.folder), clone, run.folder, branch, n), left: left === "committed" };
      } catch (error) {
        if (timedOut(error)) throw error;
        return { kind: "unreadable", reason: (error as Error).message };
      }
    },
    // The ticket's branch, on the code host, at `head` (a parked ticket's branch must exist there for the chef's files to land on it).
    async publish(head: string, branch: string): Promise<void> {
      await git(clone, ["push", "--quiet", "origin", `${head}:refs/heads/${branch}`]);
    },
    // The head of a folder, which the clone must have: a commit it lacks is looked for at the origin, never fetched from the folder.
    async headOf(folder: string): Promise<string> {
      const head = (await sandbox.read(folder, ["rev-parse", "HEAD"])).trim();
      if ((await sha(head)) === "") await git(clone, ["fetch", "--quiet", "origin"]);
      if ((await sha(head)) === "") throw new Error(`the head ${head} of ${folder} is not in the clone: it was never published`);
      return head;
    },
    // The ticket takes `target` in again, and its branch is pushed from the clone if that merged; a conflict is aborted.
    async mergeIn(n: number, target: string, branch: string): Promise<void> {
      const folder = await prepare(n, branch, target, true), run = await repo(n);
      if (!(await bringInTarget(run, target))) return void (await sandbox.write(folder, ["merge", "--abort"]).catch(() => ""));
      const head = await fetchTicket(git, sandbox.uploadPack(folder), clone, folder, branch, n);
      await git(clone, ["push", "--quiet", "origin", `${head}:refs/heads/${branch}`]);
    },
    // The ticket is over: its folder goes, and what the clone fetched of it.
    remove: async (n: number): Promise<void> => {
      for (const folder of [folderOf(n), asideOf(n)]) rmSync(folder, { recursive: true, force: true });
      await git(clone, ["update-ref", "-d", ticketRef(n)]).catch(unlessTimedOut(() => ""));
    },
  };
}
