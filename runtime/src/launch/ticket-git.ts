import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { claudeDir, hiddenDirs, privateEntries } from "./cloison.ts";
import { ENGINES } from "../engine/index.ts";
import { FORBIDDEN_READS } from "../bac-a-sable/index.ts";
import { programSettings } from "./ticket-config.ts";
import { limitOf, GitTimeout, gitLimits, stop, strict, type GitLimits, execFileSync, spawn, type ChildProcess, SEATBELT } from "../shared/index.ts";

export type TicketGit = (dir: string, args: string[], input?: string) => Promise<string>;

const objectsOf = (home: string): string => (existsSync(join(home, ".git", "objects")) ? join(home, ".git", "objects") : join(home, "objects"));

export function hiddenOf(env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME, tokens = ENGINES.flatMap((one) => one.credentialFile(env) ?? []);
  const found = [...hiddenDirs(env), ...tokens, ...(home ? [...FORBIDDEN_READS, ...privateEntries(env)].map((path) => join(home, path)) : []), ...(home ? [claudeDir(env, home)] : [])].flatMap((path) => {
    try { return [realpathSync.native(path)]; } catch { return []; }
  });
  const unique = [...new Set(found)].sort();
  return unique.filter((path, i) => !unique.slice(0, i).some((up) => path.startsWith(up === "/" ? "/" : `${up}/`)));
}

export function bwrapArgs(clone: string, dir: string, write: boolean, hidden: string[], net = false, tmp?: string): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  const objects = objectsOf(home);
  return [
    "--die-with-parent", "--new-session", "--unshare-pid", ...(net ? [] : ["--unshare-net"]),
    "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
    ...hidden.flatMap((path) => (statSync(path).isDirectory() ? [] : ["--ro-bind", "/dev/null", path])),
    ...hidden.flatMap((path) => (statSync(path).isDirectory() ? ["--tmpfs", path] : [])),
    ...(tmp === undefined ? [] : ["--bind", tmp, "/tmp"]),
    ...(parent === "/" ? [] : ["--tmpfs", parent]),
    "--tmpfs", home, "--ro-bind", objects, objects, "--remount-ro", home,
    write ? "--bind" : "--ro-bind", folder, folder,
    ...(parent === "/" ? [] : ["--remount-ro", parent]),
    "--remount-ro", "/dev", "--chdir", folder, "--",
  ];
}

const DISPLAY_RULE = "(allow mach-lookup (global-name \"com.apple.windowserver.active\") (global-name \"com.apple.CARenderServer\") (global-name \"com.apple.CoreDisplay.master\") (global-name \"com.apple.MTLCompilerService\") (global-name \"com.apple.gpumemd.source\") (global-name \"com.apple.cvmsServ\"))";
export function seatbeltArgs(clone: string, dir: string, write: boolean, hidden: string[], display = false, net = false): string[] {
  const folder = realpathSync.native(dir), home = realpathSync.native(clone), parent = dirname(folder);
  const objects = objectsOf(home);
  const up = (path: string): string[] => (path === dirname(path) ? [path] : [path, ...up(dirname(path))]);
  const ways = [...new Set([folder, objects].flatMap(up))];
  const profile = [
    "(version 1)", "(allow default)", "(deny network*)", ...(net ? ['(allow network* (remote ip "localhost:*"))'] : []),
    "(deny lsopen)", "(deny mach-lookup)", "(deny mach-register)",
    '(deny process-exec (literal "/usr/bin/open") (literal "/usr/bin/osascript"))',
    "(deny file-write*)", '(allow file-write* (literal "/dev/null"))',
    ...(write ? ['(allow file-write* (subpath (param "FOLDER")))'] : []),
    ...hidden.map((_, i) => `(deny file-read* (subpath (param "HIDDEN${i}")))`),
    ...(parent === "/" ? [] : ['(deny file-read* (subpath (param "PARENT")))']),
    '(deny file-read* (subpath (param "CLONE")))', '(allow file-read* (subpath (param "OBJECTS")))',
    '(allow file-read* (subpath (param "FOLDER")))',
    ...ways.map((_, i) => `(allow file-read-metadata (literal (param "WAY${i}")))`),
    display ? DISPLAY_RULE : "",
  ].join("\n");
  return ["-D", `FOLDER=${folder}`, "-D", `PARENT=${parent}`, "-D", `CLONE=${home}`, "-D", `OBJECTS=${objects}`, ...hidden.flatMap((path, i) => ["-D", `HIDDEN${i}=${path}`]), ...ways.flatMap((way, i) => ["-D", `WAY${i}=${way}`]), "-p", profile];
}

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
      if (!isOwnFolder(folder)) return reject(new Error(`git ${args[0]}: ${folder} is a link, or lies behind one: no git run`));
      const limit = limitOf(args, limits), hidden = hiddenOf(given);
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
  const scrub = async (dir: string): Promise<void> => {
    for (const scope of ["--local", "--worktree"]) {
      let names: string[];
      try { names = (await exec(dir, ["config", scope, "--no-includes", "--list", "--name-only", "-z"], "", true)).split("\0").filter(Boolean); } catch (error) {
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
