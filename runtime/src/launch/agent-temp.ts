import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { attempt } from "../shared/index.ts";

const ROOT = "brigade-cc";
const LETTER = { cook: "c", pass: "p", manager: "m", supervisor: "s", second: "n" } as const;
type Kind = keyof typeof LETTER;

const prefixOf = (kind: Kind, cwd: string) => `${LETTER[kind]}${createHash("sha256").update(cwd).digest("hex").slice(0, 7)}`;
let launches = 0;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; } };

function unsound(temporary: string): string | null {
  const root = join(temporary, ROOT), { uid } = lstatSync(root), real = realpathSync(root);
  if (process.getuid !== undefined && uid !== process.getuid()) return `${root} belongs to uid ${uid}`;
  return real === join(realpathSync(temporary), ROOT) ? null : `${root} resolves to ${real}`;
}

const canonical = (temporary: string) => attempt(() => realpathSync(temporary), temporary);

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
  for (const name of readdirSync(root)) {
    const pid = name.startsWith(prefix) ? parseInt(name.slice(prefix.length), 36) : NaN;
    if (Number.isInteger(pid) && (pid === process.pid || !alive(pid))) rmSync(join(root, name), { recursive: true, force: true });
  }
  launches = (launches + 1) % 36;
  const place = join(root, `${prefix}${process.pid.toString(36)}.${launches.toString(36)}`);
  rmSync(place, { recursive: true, force: true });
  mkdirSync(place, { mode: 0o700 });
  return place;
}
