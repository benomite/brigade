// A tool without a secret, run by the cook itself: in its own sandbox, in its worktree, so `capture` and `drive` show the cook's change.
// The declaration is read in the worktree: a cook that marks a tool as secretless only makes its own sandbox run its own script, which has no secret.
import { join } from "node:path";
import { readText } from "../read-json.ts";
import { spawnSync } from "../shared/sans-invite.ts";
import { readTools, TOOLS_DECLARATION } from "../shared/tools-declaration.ts";

// The exit code of the tool, or null when the tool is not a secretless tool of the worktree (the kitchen is asked then).
export function runLocal(worktree: string, name: string, args: string[]): number | null {
  const file = join(worktree, TOOLS_DECLARATION);
  const tool = readTools(readText(file, `{"tools":[]}`)).tools.find((one) => one.name === name);
  if (tool === undefined || tool.secret !== undefined) return null;
  const [program = "", ...fixed] = tool.command.split(/\s+/);
  const done = spawnSync(join(worktree, program), [...fixed, ...args], { cwd: worktree, env: { ...process.env, BRIGADE_WORKTREE: worktree }, stdio: "inherit", shell: false });
  return done.status ?? 1;
}
