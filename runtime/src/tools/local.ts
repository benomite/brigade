import { join } from "node:path";
import { readText, spawnSync, readTools, TOOLS_DECLARATION } from "../shared/index.ts";

export function runLocal(worktree: string, name: string, args: string[]): number | null {
  const file = join(worktree, TOOLS_DECLARATION);
  const tool = readTools(readText(file, `{"tools":[]}`)).tools.find((one) => one.name === name);
  if (tool === undefined || tool.secret !== undefined || tool.display === true) return null;
  const [program = "", ...fixed] = tool.command.split(/\s+/);
  const done = spawnSync(join(worktree, program), [...fixed, ...args], { cwd: worktree, env: { ...process.env, BRIGADE_WORKTREE: worktree }, stdio: "inherit", shell: false });
  return done.status ?? 1;
}
