// Each agent's own temporary root for Claude Code (#5156). Without it, every `claude` of the station keeps its task
// outputs under the same `<tmp>/claude-<uid>`, shared by all the agents of all the projects: removed or replaced under a
// running agent, Claude Code refuses each of its commands from then on ("task output swap refused (tasks dir moved or
// linked)"), even once the folder is back. `CLAUDE_CODE_TMPDIR` gives each launch a root of its own, made empty, that
// no other agent's `claude` uses. Its name is short: Claude Code wants its root under 44 bytes.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = "brigade-cc";
// One letter per kind: a cook and the pass of the same worktree never share a root.
const LETTER = { cook: "c", pass: "p", manager: "m", supervisor: "s" } as const;
type Kind = keyof typeof LETTER;

const placeOf = (temporary: string, kind: Kind, cwd: string) => join(temporary, ROOT, `${LETTER[kind]}${createHash("sha256").update(cwd).digest("hex").slice(0, 10)}`);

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

// Made fresh at each launch: the kitchen never runs two agents of one kind on one folder at once, so what is there is
// what the previous one left. A link or a file in place of the common folder is removed first, never followed.
export function agentTemp(temporary: string, kind: Kind, cwd: string): string {
  const root = join(temporary, ROOT);
  const found = lstatSync(root, { throwIfNoEntry: false });
  if (found !== undefined && !found.isDirectory()) rmSync(root, { force: true });
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const reason = unsound(temporary);
  if (reason !== null) throw new Error(`no agent launched: its Claude Code root would be made through ${reason}`);
  const place = placeOf(temporary, kind, cwd);
  rmSync(place, { recursive: true, force: true });
  mkdirSync(place, { mode: 0o700 });
  return place;
}

// An agent of a worktree ended: its root goes with it, and only its own (the pass that began on the worktree as its cook
// ended keeps its root), only through the kitchen's own folder. Otherwise nothing is removed, and the reason is returned.
export function endAgentTemp(temporary: string, kind: Kind, cwd: string): string | null {
  const reason = lstatSync(join(temporary, ROOT), { throwIfNoEntry: false }) === undefined ? null : unsound(temporary);
  if (reason !== null) return `the Claude Code roots of ${cwd} are kept: ${reason}`;
  rmSync(placeOf(temporary, kind, cwd), { recursive: true, force: true });
  return null;
}
