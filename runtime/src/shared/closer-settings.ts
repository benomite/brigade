// The closer's settings, in `.claude/brigade/projet.json` (`closer`): without a calibration the kitchen opens no closing pass.
export const CLOSER_FILE = ".claude/brigade/projet.json", DEFAULT_REMOVED_LINES = 500;
export type CloserOfProject = { calibration: { model: string; effort: string } | null; maxRemovedLines: number | null };
export function readCloserSettings(text: string | null): CloserOfProject {
  try {
    const closer = (JSON.parse(text ?? "{}") as { closer?: { calibration?: { model?: unknown; effort?: unknown }; maxRemovedLines?: unknown } }).closer ?? {};
    const { model, effort } = closer.calibration ?? {};
    const lines = closer.maxRemovedLines;
    return { calibration: typeof model === "string" && typeof effort === "string" ? { model, effort } : null, maxRemovedLines: typeof lines === "number" && Number.isSafeInteger(lines) && lines > 0 ? lines : null };
  } catch { return { calibration: null, maxRemovedLines: null }; }
}
