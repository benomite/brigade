// A git command of the kitchen in a ticket's own repository (#5214), run inside the agents' bwrap enclosure (the flags are
// those of `cloison.ts`): no network, a write only in the ticket's folder (none for a reading), and of the project's clone
// only the `objects` the ticket repository borrows, read-only. Nothing the folder holds can start a program outside it.
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { limitOf, GitTimeout, gitLimits, type GitLimits } from "../worktree-git.ts";
import { spawn, type ChildProcess } from "../sans-invite.ts";

import { execFileSync } from "../sans-invite.ts";
import { SEATBELT } from "./detection.ts";

export type TicketGit = (dir: string, args: string[], input?: string) => Promise<string>;

// What git is given by its environment, which wins over every configuration file: no hook, no file watcher.
const CONFIG = [["core.fsmonitor", "false"], ["core.hooksPath", "/dev/null"], ["submodule.recurse", "false"]] as const;

export function bwrapArgs(clone: string, dir: string, write: boolean): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  // A working clone keeps them in `.git`, a bare one beside its `config`.
  const objects = existsSync(join(home, ".git", "objects")) ? join(home, ".git", "objects") : join(home, "objects");
  return [
    "--die-with-parent", "--new-session", "--unshare-pid", "--unshare-net",
    // In this order: a mount covers those before it.
    "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
    // The other tickets' folders are an empty place; so is the clone, but for the objects the repository borrows.
    ...(parent === "/" ? [] : ["--tmpfs", parent]),
    "--tmpfs", home, "--ro-bind", objects, objects, "--remount-ro", home,
    write ? "--bind" : "--ro-bind", folder, folder,
    ...(parent === "/" ? [] : ["--remount-ro", parent]),
    // The enclosure's own /dev is writable, and the mount points made under it with it: close it.
    "--remount-ro", "/dev", "--chdir", folder, "--",
  ];
}

// The same limits as `bwrapArgs`, in Seatbelt: the last rule that matches wins, so each allow comes after the deny that it
// cuts into. Paths are parameters (`-D`), never spliced in the profile text.
export function seatbeltArgs(clone: string, dir: string, write: boolean): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  const objects = existsSync(join(home, ".git", "objects")) ? join(home, ".git", "objects") : join(home, "objects");
  const ways = [...new Set([folder, objects].flatMap((path) => { const up: string[] = []; for (let at = path; ; at = dirname(at)) { up.push(at); if (at === dirname(at)) break; } return up; }))];
  const profile = [
    "(version 1)", "(allow default)", "(deny network*)",
    "(deny file-write*)", '(allow file-write* (literal "/dev/null"))',
    ...(write ? ['(allow file-write* (subpath (param "FOLDER")))'] : []),
    // The other tickets' folders and the clone are out of reach, but for the objects the repository borrows and its own folder.
    ...(parent === "/" ? [] : ['(deny file-read* (subpath (param "PARENT")))']),
    '(deny file-read* (subpath (param "CLONE")))', '(allow file-read* (subpath (param "OBJECTS")))',
    '(allow file-read* (subpath (param "FOLDER")))',
    // git resolves its folder and the objects path component by component (lstat): the metadata of each folder above them, not their content.
    ...ways.map((_, i) => `(allow file-read-metadata (literal (param "WAY${i}")))`),
  ].join("\n");
  return ["-D", `FOLDER=${folder}`, "-D", `PARENT=${parent}`, "-D", `CLONE=${home}`, "-D", `OBJECTS=${objects}`, ...ways.flatMap((way, i) => ["-D", `WAY${i}=${way}`]), "-p", profile];
}

// Whether the macOS sandbox runs here (it does not inside another sandbox, nor without its tool): the reason it does not, else null.
export function seatbeltRefusal(bin: string): string | null {
  try {
    execFileSync(bin, ["-p", "(version 1)(allow default)", "/usr/bin/true"], { stdio: "ignore", timeout: 10_000 });
    return null;
  } catch (error) {
    return `no git run: on macOS every git step of a ticket runs inside the Seatbelt sandbox, and \`${bin}\` is not usable (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`;
  }
}

const isOwnFolder = (folder: string): boolean => {
  try { return join(realpathSync.native(dirname(folder)), basename(folder)) === realpathSync.native(folder); } catch { return true; }
};

function stop(child: ChildProcess): void {
  if (child.pid !== undefined) try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
}

export function ticketGit(clone: string, write: boolean, options: { bin?: string; env?: NodeJS.ProcessEnv; limits?: GitLimits; platform?: NodeJS.Platform } = {}): TicketGit {
  const given = options.env ?? process.env, limits = options.limits ?? gitLimits(given), mac = (options.platform ?? process.platform) === "darwin";
  const bin = options.bin ?? (mac ? SEATBELT : given.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap");
  let refusal: string | null | undefined;
  return (dir, args, input = "") =>
    new Promise<string>((done, reject) => {
      if (mac) {
        refusal ??= seatbeltRefusal(bin);
        if (refusal !== null) return reject(new Error(refusal));
      }
      const folder = resolve(dir);
      // The folder itself is never a link (an agent cannot make it one: its parent is read-only to it): a step never lands in what a link names.
      if (!isOwnFolder(folder)) return reject(new Error(`git ${args[0]}: ${folder} is a link, or lies behind one: no git run`));
      const limit = limitOf(args, limits);
      const env: NodeJS.ProcessEnv = {
        PATH: given.PATH, LANG: "C", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0",
        GIT_CONFIG_COUNT: String(CONFIG.length),
        ...Object.fromEntries(CONFIG.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])),
      };
      let child: ChildProcess;
      try {
        child = spawn(bin, [...(mac ? seatbeltArgs(clone, folder, write) : bwrapArgs(clone, folder, write)), "git", ...args], { env, detached: true, stdio: "pipe", ...(mac ? { cwd: folder } : {}) });
      } catch (error) {
        return reject(error);
      }
      const out: Buffer[] = [], err: Buffer[] = [];
      let over = false;
      const timer = setTimeout(() => { over = true; stop(child); }, limit);
      child.stdout!.on("data", (chunk: Buffer) => out.push(chunk));
      child.stderr!.on("data", (chunk: Buffer) => err.push(chunk));
      child.on("error", (error) => { clearTimeout(timer); reject(new Error(`git ${args[0]}: ${error.message}`)); });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (over) return reject(new GitTimeout(`git ${args.join(" ")} (in ${folder}): stopped after ${limit / 1000} s, its time limit`));
        if (code === 0) return done(Buffer.concat(out).toString());
        reject(Object.assign(new Error(`git ${args[0]}: ${Buffer.concat(err).toString().trim() || `exited with ${code ?? signal}`}`), { stdout: Buffer.concat(out).toString() }));
      });
      child.stdin!.on("error", () => {}).end(input);
    });
}
