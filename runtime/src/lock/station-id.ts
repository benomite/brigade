// The station's own random ID (#5148): what its projects' lock will name (plan 2026-12-01-one-station-lock.md, task 1).
// `<stationDir>/kitchen/station-id.json` holds `{"format":1,"id":"<32 hex>","machine":"<64 hex>"|null}`, mode 0600, and is
// created once. `machine` is a SHA-256 of what identifies the computer: a station folder copied to another computer
// (Migration Assistant, a restored backup) gets a new ID, and the old file is kept aside. What identifies the computer
// never leaves this file, and is never logged. An unreadable or invalid file is an error, never replaced by a new ID.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFileSync } from "../sans-invite.ts";

export class StationIdProblem extends Error {}

type IdFile = { format: 1; id: string; machine: string | null };

const ID = /^[0-9a-f]{32}$/;
const MACHINE = /^[0-9a-f]{64}$/;

// What identifies this computer, or null when it cannot tell: Linux's machine-id, macOS's IOPlatformUUID, nothing on Windows.
function thisMachine(): string | null {
  try {
    if (process.platform === "linux") return /^[0-9a-f]{32}$/.exec(readFileSync("/etc/machine-id", "utf8").trim())?.[0] ?? null;
    if (process.platform === "darwin") {
      const said = execFileSync("/usr/sbin/ioreg", ["-rd1", "-c", "IOPlatformExpertDevice"], { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] });
      return /"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f-]{36})"/.exec(said)?.[1] ?? null;
    }
  } catch {}
  return null;
}

const fingerprint = (machine: string | null) => (machine === null ? null : createHash("sha256").update(`brigade station\n${machine}`).digest("hex"));

// The file's content, or null if it does not exist. Only a plain file is read: never a link's, a folder's or a pipe's.
function readIdFile(path: string): IdFile | null {
  let text: string;
  try {
    const found = lstatSync(path, { throwIfNoEntry: false });
    if (found === undefined) return null;
    if (!found.isFile() || found.size > 4096) throw new StationIdProblem(`${path} is not a plain file`);
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (error instanceof StationIdProblem) throw error;
    throw new StationIdProblem(`${path} cannot be read (${(error as NodeJS.ErrnoException).code ?? "error"})`);
  }
  let read: Partial<IdFile>;
  try { read = JSON.parse(text) as Partial<IdFile>; } catch { throw new StationIdProblem(`${path} is not valid JSON`); }
  if (typeof read !== "object" || read === null || read.format !== 1 || typeof read.id !== "string" || !ID.test(read.id) || !(read.machine === null || (typeof read.machine === "string" && MACHINE.test(read.machine)))) {
    throw new StationIdProblem(`${path} does not hold a valid station ID`);
  }
  return { format: 1, id: read.id, machine: read.machine };
}

// A new ID, written whole under a temporary name, then linked to `path`: the link fails if `path` exists, so two first
// starts keep one ID, and a crash never leaves a partial ID file. False if another start wrote it first.
function create(path: string, machine: string | null): boolean {
  const temporary = `${path}.${process.pid}-${randomBytes(6).toString("hex")}.tmp`;
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeSync(fd, `${JSON.stringify({ format: 1, id: randomBytes(16).toString("hex"), machine })}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    linkSync(temporary, path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  } finally {
    unlinkSync(temporary);
  }
}

// Puts a file that came from another computer aside, as `station-id.copied-<time>.json`. If what was moved is not that
// file (another start had already replaced it), it goes back.
function setAside(path: string, stale: IdFile, machine: string): void {
  let aside: string;
  for (let n = 0; existsSync((aside = join(dirname(path), `station-id.copied-${new Date().toISOString().replaceAll(":", "-")}${n ? `-${n}` : ""}.json`))); n++);
  try { renameSync(path, aside); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
  const moved = readIdFile(aside);
  if (moved?.id === stale.id && moved.machine === stale.machine) {
    console.error(`kitchen: the station folder came from another computer: this station gets a new ID, the old file is kept as ${aside}`);
    return;
  }
  if (moved?.machine === machine) {
    try { linkSync(aside, path); unlinkSync(aside); } catch {}
  }
}

// The station's ID: 32 lowercase hex characters. Throws a StationIdProblem when the file cannot be read or is invalid.
export function stationId(stationDir: string, machine: () => string | null = thisMachine): string {
  const path = join(stationDir, "kitchen", "station-id.json");
  const here = fingerprint(machine());
  try {
    mkdirSync(join(stationDir, "kitchen"), { recursive: true });
    for (let round = 0; round < 5; round++) {
      const found = readIdFile(path);
      if (found === null) { create(path, here); continue; }
      if (found.machine === null || here === null || found.machine === here) return found.id;
      setAside(path, found, here);
    }
  } catch (error) {
    if (error instanceof StationIdProblem) throw error;
    throw new StationIdProblem(`${path} cannot be written (${(error as NodeJS.ErrnoException).code ?? (error as Error).message})`);
  }
  throw new StationIdProblem(`${path} keeps changing`);
}
