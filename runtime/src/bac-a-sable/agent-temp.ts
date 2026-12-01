// Each agent's own temporary root for Claude Code (#5156). Without it, every `claude` of the station keeps its task
// outputs under the same `<tmp>/claude-<uid>`, shared by all the agents of all the projects: removed or replaced under a
// running agent, Claude Code refuses each of its commands from then on ("task output swap refused (tasks dir moved or
// linked)"), even once the folder is back. `CLAUDE_CODE_TMPDIR` gives each launch a root of its own, made empty, that
// no other agent's `claude` uses. Its name is short: Claude Code wants its root under 44 bytes.
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = "brigade-cc";
// One letter per kind: a cook and the pass of the same worktree never share a root.
const LETTER = { cook: "c", pass: "p", manager: "m", supervisor: "s" } as const;
type Kind = keyof typeof LETTER;

const placeOf = (temporary: string, kind: Kind, cwd: string) => join(temporary, ROOT, `${LETTER[kind]}${createHash("sha256").update(cwd).digest("hex").slice(0, 10)}`);

// Made fresh at each launch: the kitchen never runs two agents of one kind on one folder at once, so what is there is
// what the previous one left. The common folder is the runtime's own; a link or a file in its place is removed first.
export function agentTemp(temporary: string, kind: Kind, cwd: string): string {
  const root = join(temporary, ROOT);
  const found = lstatSync(root, { throwIfNoEntry: false });
  if (found !== undefined && !found.isDirectory()) rmSync(root, { force: true });
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const place = placeOf(temporary, kind, cwd);
  rmSync(place, { recursive: true, force: true });
  mkdirSync(place, { mode: 0o700 });
  return place;
}

// The agents of a worktree ended: their roots go with them.
export function endAgentTemp(temporary: string, cwd: string): void {
  for (const kind of ["cook", "pass"] as const) rmSync(placeOf(temporary, kind, cwd), { recursive: true, force: true });
}
