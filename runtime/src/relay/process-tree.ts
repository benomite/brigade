import { execFile } from "../shared/index.ts";

export type TreeOptions = {
  depuis?: number;
  plateforme?: NodeJS.Platform;
};

export type Process = { pid: number; parent: number; ne: number };

const MARGIN_MS = 1000;
const TURNS = 5;

export const POWERSHELL = "powershell.exe";
export const TABLE_SCRIPT =
  "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }) }";
const TABLE_ARGS = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", Buffer.from(TABLE_SCRIPT, "utf16le").toString("base64")];
const TABLE_OPTIONS = { encoding: "utf8" as const, windowsHide: true, timeout: 60_000, maxBuffer: 16 << 20 };

export function parseTable(text: string): Process[] {
  const table: Process[] = [];
  for (const line of text.split(/\r?\n/)) {
    const readOne = /^(\d+) (\d+) (\d+)$/.exec(line.trim());
    if (readOne) table.push({ pid: Number(readOne[1]), parent: Number(readOne[2]), ne: Number(readOne[3]) });
  }
  return table;
}

export function treeOf(table: Process[], root: number, since?: number, itself = process.pid): number[] {
  const bound = since === undefined ? null : since - MARGIN_MS;
  const byPid = new Map(table.map((p) => [p.pid, p]));
  const head = byPid.get(root);
  if (head && bound !== null && head.ne < bound) return [];
  const tree = new Set([root]);
  for (let added = 1; added > 0; ) {
    added = 0;
    for (const p of table) {
      if (tree.has(p.pid) || !tree.has(p.parent) || p.pid === itself) continue;
      if (bound !== null && p.ne < bound) continue;
      const parent = byPid.get(p.parent);
      if (parent && p.ne < parent.ne) continue;
      tree.add(p.pid);
      added += 1;
    }
  }
  return [...tree].filter((pid) => byPid.has(pid));
}

type Reading = string | "ratee" | "perdue";

function oneTurn(reading: Reading, root: number, since: number | undefined, first: boolean): boolean {
  if (reading === "ratee" || reading === "perdue") {
    if (first) kill(root);
    return reading === "ratee";
  }
  const alive = treeOf(parseTable(reading), root, since);
  for (const pid of alive) kill(pid);
  return alive.length > 0;
}

function kill(pid: number): void {
  try { process.kill(pid, "SIGKILL"); } catch {}
}

type ReadError = { code?: string | number | null; killed?: boolean; signal?: NodeJS.Signals | string | null; stdout?: unknown };

function reading(error: ReadError | null, output: unknown): Reading {
  const text = typeof output === "string" ? output : Buffer.isBuffer(output) ? output.toString("utf8") : "";
  if (!error || parseTable(text).length > 0) return text;
  if (error.code === "ENOENT" || error.code === "ETIMEDOUT" || error.killed || error.signal) return "perdue";
  return "ratee";
}

const readTable = (): Promise<Reading> => new Promise((render) => execFile(POWERSHELL, TABLE_ARGS, TABLE_OPTIONS, (error, output) => render(reading(error, output))));

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try { process.kill(-pid, signal); } catch {}
}

export async function signalTree(pid: number, signal: NodeJS.Signals, options: TreeOptions = {}): Promise<void> {
  if (!(Number.isSafeInteger(pid) && pid > 0)) return;
  if ((options.plateforme ?? process.platform) !== "win32") return signalGroup(pid, signal);
  for (let round = 0; round < TURNS; round++) {
    if (!oneTurn(await readTable(), pid, options.depuis, round === 0)) return;
  }
}
