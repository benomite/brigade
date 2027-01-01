import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { engine, ENGINES } from "../engine/index.ts";
import { InvalidConfig } from "../shared/index.ts";
import { FORBIDDEN_READS } from "../sandbox/index.ts";

export type CommandLine = { commande: string; args: string[] };

export type Access = { cwd: string; depot: "ecriture" | "lecture" | null; lit?: string[] };

export type Partition = {
  bin: string;
  masques: string[];
  identifiants: string;
  jeton: string | null;
  claude: string;
  envelopper(launch: CommandLine, access: Access): CommandLine;
};

const IGNORE_TERM = 'trap "" TERM; exec "$@"';
const DEFAULT_TERM = ["env", "--default-signal=TERM"];

const real = (path: string): string => {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(real(parent), basename(absolute));
};
export const under = (root: string, path: string) => {
  const to = relative(real(root), real(path));
  return to === "" || (!to.startsWith("..") && !isAbsolute(to));
};

const DEFAULT_PRIVATE = [".cache", ".npm", ".claude.json"];

const MIXED_DIRS = [".local", join(".local", "share"), join(".local", "state")];

const isOfKind = (path: string, what: "isFile" | "isDirectory" | "isSymbolicLink"): boolean => {
  try {
    return lstatSync(path)[what]();
  } catch {
    return false;
  }
};

const prime = (source: string, target: string) => {
  try {
    lstatSync(target);
    return;
  } catch {
  }
  try {
    copyFileSync(source, target, constants.COPYFILE_EXCL);
  } catch {
  }
};

export const hiddenDirs = (env: Record<string, string | undefined>): string[] => [...new Set((env.BRIGADE_SANDBOX_HIDDEN ?? "").split(delimiter).filter(Boolean))];

export const privateEntries = (env: Record<string, string | undefined>): string[] => [...new Set([...DEFAULT_PRIVATE, ...(env.BRIGADE_SANDBOX_PRIVATE ?? "").split(":").filter(Boolean)])];

export const claudeDir = (env: Record<string, string | undefined>, home: string): string => env.CLAUDE_CONFIG_DIR || join(home, ".claude");

export function partitionConfig(env: Record<string, string | undefined>, places: { repertoireEtat: string; clone: string }): Partition | null {
  const bin = env.BRIGADE_SANDBOX_BIN;
  const raw = env.BRIGADE_SANDBOX_HIDDEN ?? "";
  if (!bin) {
    if (raw !== "") throw new InvalidConfig("BRIGADE_SANDBOX_HIDDEN is set without BRIGADE_SANDBOX_BIN: nothing would be hidden — set the path of `bwrap`, or remove the variable");
    return null;
  }
  if (!isAbsolute(bin) || !existsSync(bin)) throw new InvalidConfig(`invalid BRIGADE_SANDBOX_BIN: “${bin}” — expected the absolute path of \`bwrap\` (/usr/bin/bwrap), and it must exist`);
  const home = env.HOME;
  if (!home) throw new InvalidConfig("BRIGADE_SANDBOX_BIN is set, but HOME is not: the partition does not know where the account keeps its credentials");
  const hiddenPaths = hiddenDirs(env);
  if (hiddenPaths.length === 0) {
    throw new InvalidConfig(`BRIGADE_SANDBOX_BIN is set without BRIGADE_SANDBOX_HIDDEN: the partition would hide nothing — set the directories that hold the state and the secrets of all projects, separated by “${delimiter}” (/var/lib/brigade${delimiter}/etc/brigade)`);
  }
  const temporary = resolve(env.TMPDIR || tmpdir());
  if (under(temporary, "/usr")) throw new InvalidConfig(`invalid TMPDIR: “${temporary}” would open the system to writing in the partition — set a temporary directory of its own`);
  for (const mask of hiddenPaths) {
    const refuse = (why: string): never => {
      throw new InvalidConfig(`invalid BRIGADE_SANDBOX_HIDDEN: “${mask}” ${why}`);
    };
    if (!isAbsolute(mask)) refuse("is not an absolute path");
    if (existsSync(mask) && !statSync(mask).isDirectory()) refuse("is not a directory — hide the one that contains it");
    for (const [guard, what] of [[home, "the account's home directory: neither `claude` nor `git` would find anything there any more"], ["/tmp", "/tmp"], [temporary, `the temporary directory (${temporary})`], ["/usr", "the system"]] as const) {
      if (under(mask, guard)) refuse(`would hide ${what}`);
    }
  }
  const toCover: Array<[string, string | undefined]> = [
    ["BRIGADE_STATE_DIR", places.repertoireEtat],
    ["BRIGADE_REPO_DIR", places.clone],
    ["BRIGADE_SECRETS_FILE", env.BRIGADE_SECRETS_FILE],
    ["BRIGADE_GITHUB_APPS_DIR", env.BRIGADE_GITHUB_APPS_DIR],
    ...ENGINES.map((one): [string, string | undefined] => [one.credentialVariable, one.credentialFile(env) ?? undefined]),
  ];
  for (const [variable, path] of toCover) {
    if (path && !hiddenPaths.some((mask) => under(mask, path))) {
      throw new InvalidConfig(`${variable} (${path}) is not under any directory of BRIGADE_SANDBOX_HIDDEN (${hiddenPaths.join(", ")}): a cook would read it despite the partition — add it there, or move it`);
    }
  }

  const privatePaths = privateEntries(env);
  for (const name of privatePaths) {
    if (name.includes("/") || name === "." || name === "..") {
      throw new InvalidConfig(`invalid BRIGADE_SANDBOX_PRIVATE: “${name}” — expected names of entries of the account's home directory, separated by “:” (.cargo:.gradle)`);
    }
  }

  const claude = claudeDir(env, home);
  const credentials = join(claude, ".credentials.json");
  const privateOne = join(places.repertoireEtat, "claude");
  const token = engine.credentialFile(env);
  const others = ENGINES.filter((one) => one !== engine).flatMap((one) => one.credentialFile(env) ?? []);
  const empty = join(places.repertoireEtat, "jeton-vide");
  const account = join(places.repertoireEtat, "compte");
  const forbiddenPaths = FORBIDDEN_READS.map((path) => join(...path.split("/")));
  const bind = (option: string, path: string) => [option, path, path];

  const accountMounts = (): string[] => {
    mkdirSync(account, { recursive: true });
    for (const name of privatePaths) {
      if (isOfKind(join(home, name), "isFile")) prime(join(home, name), join(account, name));
      else if (!existsSync(join(account, name)) && isOfKind(join(home, name), "isDirectory")) mkdirSync(join(account, name), { recursive: true });
    }
    const render = (folder: string): string[] => {
      let entries: string[] = [];
      try {
        entries = readdirSync(join(home, folder));
      } catch {
      }
      return entries.flatMap((name) => {
        const path = join(folder, name);
        if ((folder === "" && privatePaths.includes(name)) || join(home, path) === claude) return [];
        if (forbiddenPaths.includes(path)) return [];
        const ancestor = forbiddenPaths.some((forbidden) => forbidden.startsWith(`${path}/`));
        if (ancestor && isOfKind(join(home, path), "isSymbolicLink")) return [];
        if ((MIXED_DIRS.includes(path) || ancestor) && isOfKind(join(home, path), "isDirectory")) {
          if (!isOfKind(join(account, path), "isDirectory")) {
            rmSync(join(account, path), { recursive: true, force: true });
            mkdirSync(join(account, path));
          }
          return render(path);
        }
        return bind("--ro-bind-try", join(home, path));
      });
    };
    return ["--bind", account, home, ...render("")];
  };

  const repositoryMounts = (cwd: string, written: boolean, reads: string[]): string[] => {
    const option = written ? "--bind" : "--ro-bind";
    if (under(places.clone, cwd)) return bind("--ro-bind", cwd);
    const objects = join(existsSync(join(places.clone, ".git")) ? join(places.clone, ".git") : places.clone, "objects");
    const parent = dirname(resolve(cwd));
    const covers = [home, "/tmp", temporary].some((path) => under(parent, path));
    const rendered = covers ? [] : reads.filter((file) => under(parent, file) && existsSync(file));
    return [
      ...(covers ? [] : ["--tmpfs", parent]),
      ...["--tmpfs", places.clone, ...(existsSync(objects) ? bind("--ro-bind", objects) : []), "--remount-ro", places.clone],
      ...bind(option, cwd),
      ...rendered.flatMap((file) => bind("--ro-bind", file)),
      ...(covers ? [] : ["--remount-ro", parent]),
    ];
  };

  return {
    bin,
    masques: hiddenPaths,
    identifiants: credentials,
    jeton: token,
    claude: privateOne,
    envelopper({ commande: command, args }, access) {
      mkdirSync(privateOne, { recursive: true });
      if ((token !== null || others.length > 0) && !(isOfKind(empty, "isFile") && statSync(empty).size === 0)) {
        rmSync(empty, { recursive: true, force: true });
        writeFileSync(empty, "", { flag: "wx", mode: 0o400 });
      }
      return {
        commande: "/bin/sh",
        args: [
          "-c",
          IGNORE_TERM,
          "brigade",
          bin,
          "--die-with-parent",
          "--unshare-pid",
          ...["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"],
          ...bind("--bind", "/tmp"),
          ...(under("/tmp", temporary) || !existsSync(temporary) ? [] : bind("--bind", temporary)),
          ...accountMounts(),
          ...hiddenPaths.filter((mask) => existsSync(mask)).flatMap((mask) => ["--tmpfs", mask]),
          ...["--bind", privateOne, claude],
          ...bind("--ro-bind-try", credentials),
          ...[...(token === null ? [] : [token]), ...others].flatMap((file) => ["--ro-bind", empty, file]),
          ...(access.lit ?? []).flatMap((file) => bind("--ro-bind", file)),
          ...(access.depot === null ? [] : repositoryMounts(access.cwd, access.depot === "ecriture", access.lit ?? [])),
          ...["--chdir", access.cwd, "--"],
          ...DEFAULT_TERM,
          command,
          ...args,
        ],
      };
    },
  };
}

export function wrap(partition: Pick<Partition, "envelopper"> | null, launch: CommandLine, access: Access): CommandLine {
  return partition ? partition.envelopper(launch, access) : launch;
}
