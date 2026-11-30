// What an agent sees of the clone's `.git/worktrees`. All agents share it, yet an
// agent's sandbox hides the folders of the others' worktrees: its own `git worktree
// prune` (or `add`, `gc`) would take their entries for dead ones and remove them
// (#4998). The agent gets a view instead: an empty folder where only its own entry is
// the real one. What it creates there (a comparison worktree) never reaches the real
// entries, and the kitchen removes it, and the folder it made, when the agent ends.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { sous } from "../cloison.ts";

// The agent's git view of a worktree: what `cloison.ts` mounts in place of the clone's `.git`.
export const viewOf = (state: string, cwd: string) => join(state, "vues-git", encodeURIComponent(resolve(cwd)));

const text = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
};

// The name of the worktree's own entry, if `git` (not its `.git` file, which the agent can rewrite) agrees: the entry
// must point back at this very worktree.
export function ownEntry(git: string, cwd: string): string | null {
  const pointer = text(join(cwd, ".git"));
  const name = /^gitdir:\s*(.+)$/m.exec(pointer ?? "")?.[1]?.trim();
  if (name === undefined || resolve(dirname(name)) !== resolve(git, "worktrees")) return null;
  const entry = resolve(name).slice(resolve(git, "worktrees").length + 1);
  return text(join(git, "worktrees", entry, "gitdir")) === join(resolve(cwd), ".git") ? entry : null;
}

const realEntries = (git: string): string[] => {
  try {
    return readdirSync(join(git, "worktrees")).filter((name) => lstatSync(join(git, "worktrees", name)).isDirectory());
  } catch {
    return [];
  }
};

// The mounts that put the view in place of the real `.git/worktrees`, after the view itself is mounted at `git`.
export function worktreesMounts(git: string, vue: string, cwd: string, option: "--bind" | "--ro-bind"): string[] {
  const view = join(vue, "worktrees");
  // A link left there by an agent would send the mount elsewhere.
  if (existsSync(view) && !lstatSync(view).isDirectory()) rmSync(view, { recursive: true, force: true });
  const own = ownEntry(git, cwd);
  if (own !== null && existsSync(view) && readdirSync(view).includes(own) && !lstatSync(join(view, own)).isDirectory()) rmSync(join(view, own), { force: true });
  // Made now: a read-only view could not take its mount point later.
  mkdirSync(own === null ? view : join(view, own), { recursive: true });
  // The other entries are put back read-only: git must still see their HEAD and index (a `prune --expire=now` would
  // delete the objects they stage), and can still neither remove nor change them.
  const others = realEntries(git).filter((name) => name !== own);
  for (const name of others) mkdirSync(join(view, name), { recursive: true });
  return [
    option, view, join(git, "worktrees"),
    ...(own === null ? [] : [option, join(git, "worktrees", own), join(git, "worktrees", own)]),
    ...others.flatMap((name) => ["--ro-bind", join(git, "worktrees", name), join(git, "worktrees", name)]),
  ];
}

// Does a real entry of the clone already own this worktree? Then it is no agent's to remove.
const registered = (git: string, folder: string): boolean => {
  try {
    return readdirSync(join(git, "worktrees")).some((name) => text(join(git, "worktrees", name, "gitdir")) === join(folder, ".git"));
  } catch {
    return false;
  }
};

// The agent ended: the worktrees it made beside its own are removed with their entries. Only a folder under the
// agent's worktree or a temporary folder, that is not a worktree of the clone and whose `.git` points at the entry.
export function endAgentWorktrees(place: { state: string; clone: string; env: NodeJS.ProcessEnv }, cwd: string): string[] {
  const git = existsSync(join(place.clone, ".git")) ? join(place.clone, ".git") : place.clone;
  const view = join(viewOf(place.state, cwd), "worktrees");
  const own = ownEntry(git, cwd);
  const roots = [resolve(cwd), "/tmp", resolve(place.env.TMPDIR || tmpdir())];
  const removed: string[] = [];
  for (const name of existsSync(view) ? readdirSync(view) : []) {
    if (name === own) continue;
    const entry = join(view, name);
    const dot = text(join(entry, "gitdir"));
    const folder = dot === null ? null : dirname(resolve(dot));
    if (folder !== null && folder !== resolve(cwd) && !sous(folder, cwd) && roots.some((root) => sous(root, folder)) && !registered(git, folder) && (text(join(folder, ".git")) ?? "").endsWith(`/worktrees/${name}`)) {
      rmSync(folder, { recursive: true, force: true });
      removed.push(folder);
    }
    rmSync(entry, { recursive: true, force: true });
  }
  return removed;
}
