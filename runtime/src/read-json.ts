import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// What `run` returns, or the fallback when it throws.
export const attempt = <T>(run: () => T, fallback: T): T => {
  try {
    return run();
  } catch {
    return fallback;
  }
};
// A file's text, or the fallback when it is missing or unreadable.
export const readText = <F = string>(file: string, fallback = "" as F): string | F => attempt<string | F>(() => readFileSync(file, "utf8"), fallback);
// A JSON file's content, or the fallback when it is missing or unreadable.
export const readJson = <T>(file: string, fallback: T): T => attempt(() => JSON.parse(readFileSync(file, "utf8")) as T, fallback);

// A file written aside, then renamed over the old one: a reader never sees half of it, and a full disk or a crash leaves
// the old one whole (#6402). Every state file of the kitchen is written so (`writeState`).
export function writeWhole(file: string, text: string, mode?: number): void {
  const aside = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(aside, text, { mode });
    renameSync(aside, file);
  } finally {
    rmSync(aside, { force: true });
  }
}
export const writeState = (file: string, value: unknown) => writeWhole(file, JSON.stringify(value));
// A state file of the kitchen, or the fallback when it is missing. One it cannot read (empty, cut, not JSON) is set aside
// with its date and its state starts afresh, said once in the log: it never fails again every turn (#6402).
const unmoved = new Set<string>(); // the broken files that could not be set aside: said once
export function readState<T>(file: string, fallback: T, log: (line: string) => void): T {
  const text = readText<null>(file, null);
  try {
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch (error) {
    const aside = `${file}.broken-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const moved = attempt(() => (renameSync(file, aside), true), false);
    if (!moved && unmoved.size === unmoved.add(file).size) return fallback;
    log(`the state file ${join(basename(dirname(file)), basename(file))} could not be read (${(error as Error).message}): ${moved ? `set aside as ${basename(aside)}` : "it could not be set aside"}, its state starts afresh`);
    return fallback;
  }
}
