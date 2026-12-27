import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

const real = (path: string): string => {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(real(parent), basename(absolute));
};

function openAtSetup(worktree: string, tool: unknown, file: unknown): boolean {
  if ((tool !== "Write" && tool !== "Edit") || typeof file !== "string" || !isAbsolute(file) || !isAbsolute(worktree)) return false;
  const to = relative(join(real(worktree), ".claude", "brigade"), real(file));
  return to !== "" && !to.startsWith("..") && !isAbsolute(to);
}

let worktree = "";
try {
  worktree = decodeURIComponent(process.argv[2] ?? "");
} catch {
}
let entry = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (piece) => (entry += piece));
process.stdin.on("end", () => {
  let call: { tool_name?: unknown; tool_input?: { file_path?: unknown } } | null;
  try {
    call = JSON.parse(entry) as typeof call;
  } catch {
    return;
  }
  if (!openAtSetup(worktree, call?.tool_name, call?.tool_input?.file_path)) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } }));
});
