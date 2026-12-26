import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";

export const attempt = <T>(run: () => T, fallback: T): T => {
  try {
    return run();
  } catch {
    return fallback;
  }
};
export const readText = <F = string>(file: string, fallback = "" as F): string | F => attempt<string | F>(() => readFileSync(file, "utf8"), fallback);
export const readJson = <T>(file: string, fallback: T): T => attempt(() => JSON.parse(readFileSync(file, "utf8")) as T, fallback);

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
const unmoved = new Set<string>();
export function readState<T>(file: string, fallback: T, log: (line: string) => void): T {
  const text = readText<null>(file, null);
  try {
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch (error) {
    const aside = `${file}.broken-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    const moved = attempt(() => (renameSync(file, aside), true), false);
    if (!moved && unmoved.size === unmoved.add(file).size) return fallback;
    log(`the state file ${basename(dirname(file))}/${basename(file)} could not be read (${(error as Error).message}): ${moved ? `set aside as ${basename(aside)}` : "it could not be set aside"}, its state starts afresh`);
    return fallback;
  }
}
