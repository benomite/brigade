import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

const reel = (chemin: string): string => {
  const absolu = resolve(chemin);
  if (existsSync(absolu)) return realpathSync(absolu);
  const parent = dirname(absolu);
  return parent === absolu ? absolu : join(reel(parent), basename(absolu));
};

function ouvertAuSetup(worktree: string, outil: unknown, fichier: unknown): boolean {
  if ((outil !== "Write" && outil !== "Edit") || typeof fichier !== "string" || !isAbsolute(fichier) || !isAbsolute(worktree)) return false;
  const vers = relative(join(reel(worktree), ".claude", "brigade"), reel(fichier));
  return vers !== "" && !vers.startsWith("..") && !isAbsolute(vers);
}

let worktree = "";
try {
  worktree = decodeURIComponent(process.argv[2] ?? "");
} catch {
}
let entree = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (morceau) => (entree += morceau));
process.stdin.on("end", () => {
  let appel: { tool_name?: unknown; tool_input?: { file_path?: unknown } } | null;
  try {
    appel = JSON.parse(entree) as typeof appel;
  } catch {
    return;
  }
  if (!ouvertAuSetup(worktree, appel?.tool_name, appel?.tool_input?.file_path)) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } }));
});
