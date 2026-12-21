import { readFileSync } from "node:fs";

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
