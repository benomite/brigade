// Each agent's own temporary root for Claude Code. Without it, every `claude` of the station keeps its task
// outputs under the same `<tmp>/claude-<uid>`, shared by all the agents of all the projects: removed or replaced under a
// running agent, Claude Code refuses each of its commands from then on ("task output swap refused (tasks dir moved or
// linked)"), even once the folder is back. `CLAUDE_CODE_TMPDIR` gives each launch a root of its own, made empty, that
// no other agent's `claude` uses. Its name is short: Claude Code wants its root under 44 bytes.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { attempt } from "../read-json.ts";

const ROOT = "brigade-cc";
// One letter per kind: a cook and the pass of the same worktree never share a root.
const LETTER = { cook: "c", pass: "p", manager: "m", supervisor: "s" } as const;
type Kind = keyof typeof LETTER;

// The name ends with the kitchen's process id: two kitchens (or a restarted one) on the same clone, each launching its
// supervisor there, never empty the root the other's `claude` is running in. 1 + 7 + 5 characters: under 44 bytes.
const prefixOf = (kind: Kind, cwd: string) => `${LETTER[kind]}${createHash("sha256").update(cwd).digest("hex").slice(0, 7)}`;
// Each launch has a root of its own, even on the same worktree: a `claude` of the previous launch still winding down can
// never write into, or have removed under it, the root of the next (#5545). The last character counts the launches (36
// then wrap, the name stays under 44 bytes with `claude-<uid>`); the place of each (kind, worktree) is kept for its end.
const launched = new Map<string, string>();
let launches = 0;
const keyOf = (temporary: string, kind: Kind, cwd: string) => `${temporary}\0${prefixOf(kind, cwd)}`;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; } };

// Why the common folder is not the kitchen's to work in, or null: it must be a real folder, the runtime's own, that
// resolves to its place. Anything else may lead elsewhere, and nothing is made or removed through it.
function unsound(temporary: string): string | null {
  const root = join(temporary, ROOT);
  const found = lstatSync(root, { throwIfNoEntry: false });
  if (found === undefined) return `${root} is missing`;
  if (!found.isDirectory()) return `${root} is ${found.isSymbolicLink() ? "a link" : "not a folder"}`;
  const uid = process.getuid?.();
  if (uid !== undefined && found.uid !== uid) return `${root} belongs to uid ${found.uid}`;
  const real = realpathSync(root);
  return real === join(realpathSync(temporary), ROOT) ? null : `${root} resolves to ${real}`;
}

// The temporary folder by its real path: Claude Code refuses its task outputs when the path it was given runs through a
// link (the real path of its tasks folder differs from the one written), and a TMPDIR that is, or sits under, a link
// would hand it exactly that, on its very first command (#5455).
const canonical = (temporary: string) => attempt(() => realpathSync(temporary), temporary);

// Made fresh at each launch: the kitchen never runs two agents of one kind on one folder at once, so what is there is
// what the previous one left. A link or a file in place of the common folder is removed first, never followed.
export function agentTemp(given: string, kind: Kind, cwd: string): string {
  mkdirSync(given, { recursive: true });
  const temporary = canonical(given);
  const root = join(temporary, ROOT);
  const found = lstatSync(root, { throwIfNoEntry: false });
  if (found !== undefined && !found.isDirectory()) rmSync(root, { force: true });
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const reason = unsound(temporary);
  if (reason !== null) throw new Error(`no agent launched: its Claude Code root would be made through ${reason}`);
  const prefix = prefixOf(kind, cwd);
  const key = keyOf(temporary, kind, cwd);
  // What a kitchen that is gone left for this place goes; a living kitchen's root is never touched. This kitchen's own
  // previous root of the place (its agent is over, or never to run again) goes too.
  for (const name of readdirSync(root)) {
    const pid = name.startsWith(prefix) ? parseInt(name.slice(prefix.length), 36) : NaN;
    if (Number.isInteger(pid) && (pid === process.pid ? join(root, name) === launched.get(key) : !alive(pid))) rmSync(join(root, name), { recursive: true, force: true });
  }
  launches = (launches + 1) % 36;
  const place = join(root, `${prefix}${process.pid.toString(36)}.${launches.toString(36)}`);
  rmSync(place, { recursive: true, force: true });
  mkdirSync(place, { mode: 0o700 });
  launched.set(key, place);
  return place;
}

// An agent of a worktree ended: its root goes with it, and only its own (the pass that began on the worktree as its cook
// ended keeps its root), only through the kitchen's own folder. Otherwise nothing is removed, and the reason is returned.
export function endAgentTemp(given: string, kind: Kind, cwd: string): string | null {
  const temporary = canonical(given);
  const reason = lstatSync(join(temporary, ROOT), { throwIfNoEntry: false }) === undefined ? null : unsound(temporary);
  if (reason !== null) return `the Claude Code roots of ${cwd} are kept: ${reason}`;
  const key = keyOf(temporary, kind, cwd);
  const place = launched.get(key);
  if (place !== undefined) rmSync(place, { recursive: true, force: true });
  launched.delete(key);
  return null;
}

export const rootId = (place: string) => { const seen = lstatSync(place); return `${seen.dev}:${seen.ino}`; };

// What the kitchen writes when an agent's own output says Claude Code refused a task output: the cause was never
// seen, so each folder of the refused path is described as it is now (kind, owner, inode, change time, real path), with
// the mounts that cover it. A folder moved or linked under the agent shows as another inode, a link or a changed real path.
const SWAP = /task output swap refused \(([^)]*)\): (\/[^\s"\\]+)/;
export function swapReport(stream: string): string | null {
  let found: RegExpExecArray | null = null;
  try { found = existsSync(stream) ? SWAP.exec(readFileSync(stream, "utf8")) : null; } catch { return null; }
  if (found === null) return null;
  const folders: string[] = [];
  for (let at = dirname(found[2] as string); at !== dirname(at); at = dirname(at)) folders.unshift(at);
  const describe = (folder: string) => {
    let seen;
    try { seen = lstatSync(folder, { throwIfNoEntry: false }); } catch (error) { return `${folder}: ${(error as NodeJS.ErrnoException).code ?? "unreadable"}`; }
    if (seen === undefined) return `${folder}: absent`;
    const kind = seen.isSymbolicLink() ? "link" : seen.isDirectory() ? "folder" : "other";
    let real = "?";
    try { real = realpathSync(folder); } catch (error) { real = (error as NodeJS.ErrnoException).code ?? "?"; }
    return `${folder}: ${kind} uid ${seen.uid} dev:ino ${seen.dev}:${seen.ino} changed ${seen.ctime.toISOString()} real ${real}`;
  };
  let mounts = "unreadable";
  try { mounts = readFileSync("/proc/self/mountinfo", "utf8").split("\n").filter((line) => { const at = line.split(" ")[4]; return at !== undefined && at !== "/" && folders.some((folder) => folder === at || folder.startsWith(`${at}/`)); }).join(" | ") || "none"; } catch {}
  return `Claude Code refused a task output (${found[1]}): ${found[2]}; ${folders.map(describe).join("; ")}; mounts covering it: ${mounts}`;
}
