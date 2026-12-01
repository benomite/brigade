// What an agent sees of the clone's `.git/worktrees`. All agents share it, yet an
// agent's sandbox hides the folders of the others' worktrees: its own `git worktree
// prune` (or `add`, `gc`) would take their entries for dead ones and remove them
// (#4998). The agent gets a view instead: its own entry is the real one, the others' are
// the real ones read-only. Its git still reads their HEAD and index, so its `prune` or
// `gc` keeps what they staged and did not commit (#5104), and can change none of them.
// What it creates there (a comparison worktree) never reaches the real entries, and the
// kitchen removes it, and the folder it made, when the agent ends.
import { existsSync, lstatSync, mkdirSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { sous } from "../cloison.ts";
import { onlyPlain, plain } from "../worktree-git.ts";

// The agent's git view of a worktree: what `cloison.ts` mounts in place of the clone's `.git`.
export const viewOf = (state: string, cwd: string) => join(state, "vues-git", encodeURIComponent(resolve(cwd)));

// Only a plain file is read (#5100): an agent may leave a link or a pipe in its worktree or its entry.
const text = (file: string): string | null => {
  try {
    return plain(file);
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
  return folder(join(git, "worktrees", entry)) && text(join(git, "worktrees", entry, "gitdir")) === join(resolve(cwd), ".git") ? entry : null;
}

// A plain folder, not a link to one.
const folder = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

// The clone's real entries that hold only plain files and folders: git in the view reads them, and would wait for a pipe.
function realEntries(git: string): string[] {
  try {
    return readdirSync(join(git, "worktrees")).filter((name) => folder(join(git, "worktrees", name)) && onlyPlain(join(git, "worktrees", name)));
  } catch {
    return [];
  }
}

// The mounts that put the view in place of the real `.git/worktrees`, after the view itself is mounted at `git`.
export function worktreesMounts(git: string, vue: string, cwd: string, option: "--bind" | "--ro-bind"): string[] {
  const view = join(vue, "worktrees");
  // A link left there by an agent would send the mount elsewhere.
  if (existsSync(view) && !lstatSync(view).isDirectory()) rmSync(view, { recursive: true, force: true });
  const own = ownEntry(git, cwd);
  const others = realEntries(git).filter((name) => name !== own);
  // What a launch left there: a link or a file is removed, not followed; the empty folder of an entry that is gone too. A
  // folder with something in it may be a comparison worktree of an agent still at work.
  for (const name of existsSync(view) ? readdirSync(view) : []) {
    if (!folder(join(view, name))) rmSync(join(view, name), { force: true });
    else if (name !== own && !others.includes(name)) try { rmdirSync(join(view, name)); } catch { /* not empty */ }
  }
  // Made now: a read-only view could not take its mount points later.
  mkdirSync(view, { recursive: true });
  for (const name of own === null ? others : [own, ...others]) mkdirSync(join(view, name), { recursive: true });
  // `-try`: an entry gone before `bwrap` mounts it does not keep the agent from starting.
  const mount = (name: string, how: string) => [how, join(git, "worktrees", name), join(git, "worktrees", name)];
  return [option, view, join(git, "worktrees"), ...(own === null ? [] : mount(own, `${option}-try`)), ...others.flatMap((name) => mount(name, "--ro-bind-try"))];
}

// Does a real entry of the clone already own this worktree? Then it is no agent's to remove.
const registered = (git: string, made: string): boolean => {
  try {
    return readdirSync(join(git, "worktrees")).some((name) => text(join(git, "worktrees", name, "gitdir")) === join(made, ".git"));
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
    // A real entry's folder is where another launch on this worktree may still hold its mount: removed, the mount would be
    // undone there. Only what the agent put in it goes.
    if (folder(join(git, "worktrees", name)) && folder(entry)) {
      for (const left of readdirSync(entry)) rmSync(join(entry, left), { recursive: true, force: true });
      continue;
    }
    const dot = text(join(entry, "gitdir"));
    const made = dot === null ? null : dirname(resolve(dot));
    if (made !== null && made !== resolve(cwd) && !sous(made, cwd) && roots.some((root) => sous(root, made)) && !registered(git, made) && (text(join(made, ".git")) ?? "").endsWith(`/worktrees/${name}`)) {
      rmSync(made, { recursive: true, force: true });
      removed.push(made);
    }
    rmSync(entry, { recursive: true, force: true });
  }
  return removed;
}
