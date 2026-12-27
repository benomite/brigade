import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_SUFFIX, bringInTarget, commitLeftovers, createTicketRepo, headAndAhead, resetTo } from "./ticket-repo.ts";
import { ticketRef, fetchTicket, type UploadPack } from "./ticket-fetch.ts";
import { startEmptyBase } from "./empty-repository.ts";
import { ListingFailed, quietFolder, type Quiet } from "./ticket-quiet.ts";
import { timedOut, unlessTimedOut, type Git } from "../shared/index.ts";

export type TicketSandbox = { write: Git; read: Git; uploadPack: (folder: string) => UploadPack };

export type Delivery = { kind: "read"; ahead: number; head: string; left: boolean } | { kind: "staged" } | { kind: "unreadable"; reason: string };

type Context = { clone: string; worktrees: string; git: Git; sandbox: TicketSandbox; log: (line: string) => void; quiet?: Quiet; base?: string };

export function ticketCooks({ clone, worktrees, git, sandbox, log, quiet = quietFolder(), base = "main" }: Context) {
  const folderOf = (n: number) => {
    const folder = join(worktrees, `${n}`), old = join(worktrees, `${n}${LEGACY_SUFFIX}`);
    if (!existsSync(folder) && lstatSync(join(old, ".git"), { throwIfNoEntry: false })?.isDirectory() === true) try { renameSync(old, folder); } catch { return old; }
    return folder;
  };
  const sha = (ref: string) => git(clone, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then((out) => out.trim(), unlessTimedOut(() => ""));
  const configured = (key: string, fallback: string) => git(clone, ["config", key]).then((out) => out.trim() || fallback, unlessTimedOut(() => fallback));
  const asideOf = (n: number) => join(worktrees, `broken-${n}`);
  const unreadable = async (folder: string): Promise<boolean> => {
    if (!existsSync(folder) || readdirSync(folder).length === 0) return false;
    if (!existsSync(join(folder, ".git"))) return true;
    if (lstatSync(join(folder, ".git")).isFile()) return false;
    return sandbox.read(folder, ["rev-parse", "--verify", "HEAD^{commit}"]).then(() => sandbox.read(folder, ["ls-files", "--stage"])).then(() => false, unlessTimedOut(() => true));
  };
  const signature = async () => ["-c", `user.name=${await configured("user.name", "Brigade")}`, "-c", `user.email=${await configured("user.email", "brigade@localhost")}`];
  const repo = async (n: number) => {
    const who = await signature();
    return { folder: folderOf(n), run: ((cwd, args, input) => sandbox.write(cwd, [...who, ...args], input)) as Git };
  };
  const point = async (n: number, branch: string): Promise<string> => {
    const commit = await sha(`refs/remotes/origin/${branch}`);
    if (commit !== "") await sandbox.write(folderOf(n), ["update-ref", `refs/remotes/origin/${branch}`, commit]);
    return commit;
  };

  const prepare = async (n: number, branch: string, target: string, forReview = false): Promise<string> => {
    const folder = folderOf(n);
    await quiet(folder);
    await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
    const run = await repo(n);
    let targetAt = await sha(`refs/remotes/origin/${target}`);
    if (targetAt === "" && target === base && !forReview) targetAt = await startEmptyBase(git, clone, base, await signature());
    const baseAt = target === base ? "" : await sha(`refs/remotes/origin/${base}`), published = await sha(`refs/remotes/origin/${branch}`);
    if (await unreadable(folder)) {
      rmSync(asideOf(n), { recursive: true, force: true }), renameSync(folder, asideOf(n));
      log(`#${n} its repository could not be read: moved to ${asideOf(n)}, made again`);
    }
    if (!existsSync(join(folder, ".git"))) {
      mkdirSync(folder, { recursive: true });
      const start = forReview ? published : (await sha(ticketRef(n))) || published || targetAt;
      await createTicketRepo(git, run.run, clone, folder, branch, start, targetAt === "" ? undefined : { branch: target, commit: targetAt });
    } else if (targetAt !== "") await sandbox.write(folder, ["update-ref", `refs/remotes/origin/${target}`, targetAt]);
    if (!forReview && published !== "") {
      await point(n, branch);
      await run.run(folder, ["merge", "--ff-only", "--quiet", `origin/${branch}`]).catch(unlessTimedOut(() => ""));
    }
    if (targetAt !== "" && target !== base && !forReview) await sandbox.write(folder, ["update-ref", `refs/heads/${target}`, targetAt]);
    if (baseAt !== "") await sandbox.write(folder, ["update-ref", `refs/remotes/origin/${base}`, baseAt]);
    if (forReview) {
      if (published === "") throw new Error(`its branch ${branch} is not published: nothing to review`);
      await point(n, branch);
      await resetTo(run, `origin/${branch}`);
    } else await bringInTarget(run, target);
    return folder;
  };

  const publish = async (head: string, branch: string): Promise<void> => void (await git(clone, ["push", "--quiet", "origin", `${head}:refs/heads/${branch}`]));
  return {
    prepare,
    aside: (n: number): string => (existsSync(asideOf(n)) ? asideOf(n) : ""),
    async finish(n: number, branch: string, base: string): Promise<Delivery> {
      try {
        await quiet(folderOf(n)).catch((error) => { if (!(error instanceof ListingFailed)) throw error; log(`#${n} ${error.message}: its delivery is read all the same, its cook has ended`); });
        const run = await repo(n);
        const left = await commitLeftovers(run, n, log); if (left === "staged") return { kind: "staged" };
        await point(n, base);
        const { head, ahead } = await headAndAhead(run, base);
        if (ahead === 0) return { kind: "read", ahead, head, left: left === "committed" };
        await run.run(run.folder, ["update-ref", `refs/heads/${branch}`, head]);
        return { kind: "read", ahead, head: await fetchTicket(git, sandbox.uploadPack(run.folder), clone, run.folder, branch, n), left: left === "committed" };
      } catch (error) {
        if (timedOut(error)) throw error;
        return { kind: "unreadable", reason: (error as Error).message };
      }
    },
    publish,
    async headOf(folder: string): Promise<string> {
      const head = (await sandbox.read(folder, ["rev-parse", "HEAD"])).trim();
      if ((await sha(head)) === "") await git(clone, ["fetch", "--quiet", "origin"]);
      if ((await sha(head)) === "") throw new Error(`the head ${head} of ${folder} is not in the clone: it was never published`);
      return head;
    },
    async mergeIn(n: number, target: string, branch: string): Promise<void> {
      const folder = await prepare(n, branch, target, true), run = await repo(n);
      if (!(await bringInTarget(run, target))) return void (await sandbox.write(folder, ["merge", "--abort"]).catch(() => ""));
      await publish(await fetchTicket(git, sandbox.uploadPack(folder), clone, folder, branch, n), branch);
    },
    remove: async (n: number): Promise<void> => {
      for (const folder of [folderOf(n), asideOf(n), join(worktrees, `${n}${LEGACY_SUFFIX}`), join(worktrees, `broken-${n}${LEGACY_SUFFIX}`)]) rmSync(folder, { recursive: true, force: true });
      await git(clone, ["update-ref", "-d", ticketRef(n)]).catch(unlessTimedOut(() => ""));
    },
  };
}
