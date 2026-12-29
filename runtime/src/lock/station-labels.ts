import { readJson } from "../shared/index.ts";

export const isWords = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => one && typeof one === "string");

export function stationLabels(settingsFile: string): string[] {
  const labels = readJson<{ traits?: unknown } | null>(settingsFile, null)?.traits;
  return isWords(labels) ? labels : [];
}
