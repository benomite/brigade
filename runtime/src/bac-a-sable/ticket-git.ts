// A git command of the kitchen in a ticket's own repository, run inside the agents' bwrap enclosure (the flags are
// those of `cloison.ts`): no network, a write only in the ticket's folder (none for a reading), and of the project's clone
// only the `objects` the ticket repository borrows, read-only. Nothing the folder holds can start a program outside it.
import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { claudeDir, hiddenDirs, privateEntries } from "../cloison.ts";
import { ENGINES } from "../engine/index.ts";
import { LECTURES_INTERDITES } from "./configuration.ts";
import { programSettings } from "./ticket-config.ts";
import { limitOf, GitTimeout, gitLimits, stop, strict, type GitLimits } from "../worktree-git.ts";
import { execFileSync, spawn, type ChildProcess } from "../shared/sans-invite.ts";
import { SEATBELT } from "./detection.ts";

export type TicketGit = (dir: string, args: string[], input?: string) => Promise<string>;

// The clone's objects, which the ticket repository borrows: a working clone keeps them in `.git`, a bare one beside its `config`.
const objectsOf = (home: string): string => (existsSync(join(home, ".git", "objects")) ? join(home, ".git", "objects") : join(home, "objects"));

// What the agents' sandbox hides, from the same sources: the directories of `BRIGADE_SANDBOX_HIDDEN` and the token file
// (`cloison.ts`), the real `claude` folder and the private entries of the home that the cloison replaces, and the credential folders
// of the user's home (`LECTURES_INTERDITES`). Only what exists, links resolved,
// and nothing under another entry.
export function hiddenOf(env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME, tokens = ENGINES.flatMap((one) => one.credentialFile(env) ?? []);
  const found = [...hiddenDirs(env), ...tokens, ...(home ? [...LECTURES_INTERDITES, ...privateEntries(env)].map((path) => join(home, path)) : []), ...(home ? [claudeDir(env, home)] : [])].flatMap((path) => {
    try { return [realpathSync.native(path)]; } catch { return []; }
  });
  const unique = [...new Set(found)].sort();
  return unique.filter((path, i) => !unique.slice(0, i).some((up) => path.startsWith(up === "/" ? "/" : `${up}/`)));
}

// `net`: the enclosure keeps the network (the project's setup reaches the pass's gate of hosts); the tool's has none.
export function bwrapArgs(clone: string, dir: string, write: boolean, hidden: string[], net = false, tmp?: string): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  const objects = objectsOf(home);
  return [
    "--die-with-parent", "--new-session", "--unshare-pid", ...(net ? [] : ["--unshare-net"]),
    // In this order: a mount covers those before it.
    "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
    // What the agents' sandbox hides: a file is an empty one, a folder an empty place (the mounts below bring back what a step needs).
    ...hidden.flatMap((path) => (statSync(path).isDirectory() ? [] : ["--ro-bind", "/dev/null", path])),
    ...hidden.flatMap((path) => (statSync(path).isDirectory() ? ["--tmpfs", path] : [])),
    // A private /tmp that the user owns (a tmpfs may be root's under a setuid bwrap): a folder of the caller's, bound over it.
    ...(tmp === undefined ? [] : ["--bind", tmp, "/tmp"]),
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
// `display` (DISPLAY_RULE): the pass's proof tool draws (Godot): it may look up the window server and the GPU services of the Mac, and no other system service (#6102).
const DISPLAY_RULE = "(allow mach-lookup (global-name \"com.apple.windowserver.active\") (global-name \"com.apple.CARenderServer\") (global-name \"com.apple.CoreDisplay.master\") (global-name \"com.apple.MTLCompilerService\") (global-name \"com.apple.gpumemd.source\") (global-name \"com.apple.cvmsServ\"))";
export function seatbeltArgs(clone: string, dir: string, write: boolean, hidden: string[], display = false, net = false): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  const objects = objectsOf(home);
  const up = (path: string): string[] => (path === dirname(path) ? [path] : [path, ...up(dirname(path))]);
  const ways = [...new Set([folder, objects].flatMap(up))];
  const profile = [
    "(version 1)", "(allow default)", "(deny network*)", ...(net ? ['(allow network* (remote ip "localhost:*"))'] : []),
    // Nothing here asks the system to start a program outside the sandbox (`open`, LaunchServices) or reaches a system service:
    // no Mach lookup (git needs none), no `lsopen`, and neither `open` nor `osascript` runs.
    "(deny lsopen)", "(deny mach-lookup)", "(deny mach-register)",
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))',
    "(deny file-write*)", '(allow file-write* (literal "/dev/null"))',
    ...(write ? ['(allow file-write* (subpath (param "FOLDER")))'] : []),
    // What the agents' sandbox hides; the allows below bring back what a step needs.
    ...hidden.map((_, i) => `(deny file-read* (subpath (param "HIDDEN${i}")))`),
    // The other tickets' folders and the clone are out of reach, but for the objects the repository borrows and its own folder.
    ...(parent === "/" ? [] : ['(deny file-read* (subpath (param "PARENT")))']),
    '(deny file-read* (subpath (param "CLONE")))', '(allow file-read* (subpath (param "OBJECTS")))',
    '(allow file-read* (subpath (param "FOLDER")))',
    // git resolves its folder and the objects path component by component (lstat): the metadata of each folder above them, not their content.
    ...ways.map((_, i) => `(allow file-read-metadata (literal (param "WAY${i}")))`),
    display ? DISPLAY_RULE : "",
  ].join("\n");
  return ["-D", `FOLDER=${folder}`, "-D", `PARENT=${parent}`, "-D", `CLONE=${home}`, "-D", `OBJECTS=${objects}`, ...hidden.flatMap((path, i) => ["-D", `HIDDEN${i}=${path}`]), ...ways.flatMap((way, i) => ["-D", `WAY${i}=${way}`]), "-p", profile];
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

export function ticketGit(clone: string, write: boolean, options: { bin?: string; env?: NodeJS.ProcessEnv; limits?: GitLimits; platform?: NodeJS.Platform } = {}): TicketGit {
  const given = options.env ?? process.env, limits = options.limits ?? gitLimits(given), mac = (options.platform ?? process.platform) === "darwin";
  const bin = options.bin ?? (mac ? SEATBELT : given.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap");
  let refusal: string | null | undefined;
  const exec = (dir: string, args: string[], input: string, write: boolean) =>
    new Promise<string>((done, reject) => {
      if (mac) {
        refusal ??= seatbeltRefusal(bin);
        if (refusal !== null) return reject(new Error(refusal));
      }
      const folder = resolve(dir);
      // The folder itself is never a link (an agent cannot make it one: its parent is read-only to it): a step never lands in what a link names.
      if (!isOwnFolder(folder)) return reject(new Error(`git ${args[0]}: ${folder} is a link, or lies behind one: no git run`));
      const limit = limitOf(args, limits), hidden = hiddenOf(given);
      // What git is given by its environment, which wins over every configuration file: no hook, no file watcher.
      const env = strict({ PATH: given.PATH, LANG: "C", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", GIT_ALLOW_PROTOCOL: "file" });
      let child: ChildProcess;
      try {
        child = spawn(bin, [...(mac ? seatbeltArgs(clone, folder, write, hidden) : bwrapArgs(clone, folder, write, hidden)), "git", ...args], { env, detached: true, stdio: "pipe", ...(mac ? { cwd: folder } : {}) });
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
  // What the folder's own configuration asks git to run is taken out of it first (a write, whichever the step: the agent is not running).
  const scrub = async (dir: string): Promise<void> => {
    for (const scope of ["--local", "--worktree"]) {
      let names: string[];
      try { names = (await exec(dir, ["config", scope, "--no-includes", "--list", "--name-only", "-z"], "", true)).split("\0").filter(Boolean); } catch (error) {
        // A repository made by files alone has no `config` yet: nothing in it asks git to run anything.
        if (scope === "--local" && existsSync(join(dir, ".git", "config"))) throw error;
        continue;
      }
      for (const name of programSettings(names)) await exec(dir, ["config", scope, "--unset-all", name], "", true);
    }
  };
  return async (dir, args, input = "") => {
    await scrub(dir);
    return exec(dir, args, input, write);
  };
}
