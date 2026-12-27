import { join } from "node:path";
import { readText, spawnSync, readTools, TOOLS_DECLARATION, withScreen } from "../shared/index.ts";

export function runLocal(worktree: string, name: string, args: string[]): number | null {
  const file = join(worktree, TOOLS_DECLARATION);
  const tool = readTools(readText(file, `{"tools":[]}`)).tools.find((one) => one.name === name);
  if (tool === undefined || tool.secret !== undefined) return null;
  const [program = "", ...fixed] = tool.command.split(/\s+/);
  const command = [join(worktree, program), ...fixed, ...args];
  const [bin = "", ...rest] = tool.display === true ? withScreen(command[0] ?? "", command.slice(1)) : command;
  const done = spawnSync(bin, rest, { cwd: worktree, env: { ...process.env, BRIGADE_WORKTREE: worktree }, stdio: "inherit", shell: false });
  return done.status ?? 1;
}
