import { inert } from "../design/index.ts";
import { TRIFECTA_UNSAID } from "../shared/index.ts";
export type Verdict = { merge: true } | { merge: false; reason: string };
const verdictLine = (result: string) => result.split("\n").filter((line) => /^\s*VERDICT\s*:/i.test(line)).at(-1)?.trim();
export function parseVerdict(result: string): Verdict | null {
  const last = verdictLine(result);
  if (last === undefined) return null;
  if (/^VERDICT\s*:\s*merge\b/i.test(last)) return { merge: true };
  const refused = /^VERDICT\s*:\s*refuse\b\s*[—:-]?\s*(.*)$/i.exec(last);
  if (refused === null) return null;
  const reason = (refused[1] ?? "").trim();
  return { merge: false, reason: reason.length >= 20 ? reason : result.trim().slice(-1500) };
}
export function parseTrifecta(result: string): string | null {
  const said = result.split("\n").findLast((line) => /^\s*TRIFECTA\s*:/i.test(line))?.replace(/^\s*TRIFECTA\s*:/i, "").replace(/\s+/g, " ").trim() ?? "";
  if (/^none\.?$/i.test(said)) return null;
  return said === "" ? TRIFECTA_UNSAID : inert(said).slice(0, 200);
}
export const parseDiagramBlock = (result: string): string | null => [...result.matchAll(/```diagram[ \t]*\n([\s\S]*?)\n[ \t]*```/g)].at(-1)?.[1] ?? null;
export const parseDepends = (result: string): string[] => [...(/^DEPENDS:\s*(.+)$/m.exec(result)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => `#${match[1]}`);
export const parsePark = (result: string): string | null => /^PARK:\s*(.+)$/m.exec(result)?.[1] ?? null;
export const filesMarker = (branch: string, result: string): string =>
  `\n\n<!-- brigade:files branch=${branch} -->` +
  [...result.matchAll(/^FILE:[ \t]*(?![/\\]|\w:)((?:(?!\.\.)[^\s`<>])+)[ \t]*—[ \t]*(.*)$/gm)]
    .map((m) => `\n- \`${m[1]}\` — ${inert(m[2] ?? "")}`)
    .join("");
export const parseStuck = (result: string): string | null => /^STUCK:\s*(.+)$/m.exec(result)?.[1] ?? null;
export const parseDone = (result: string): string | null => {
  const at = result.search(/^DONE:/m);
  return at < 0 ? null : result.slice(at);
};
export const parseSketchesQuestion = (result: string): string | null => /^SKETCHES:[ \t]*(.+)$/m.exec(result)?.[1] ?? null;
export function parseActions(result: string): unknown[] | null {
  const last = [...result.matchAll(/```json\s*\n([\s\S]*?)\n\s*```/g)].at(-1)?.[1];
  if (last === undefined) return null;
  try {
    const { actions } = JSON.parse(last) as { actions?: unknown };
    return Array.isArray(actions) ? actions : null;
  } catch { return null; }
}
const readsSomething = (answer: string) =>
  verdictLine(answer) !== undefined || parseDepends(answer).length > 0 || parsePark(answer) !== null || parseStuck(answer) !== null || parseDone(answer) !== null || parseSketchesQuestion(answer) !== null || parseActions(answer) !== null;
export function finalAnswer(answers: string[]): string {
  return answers.findLast(readsSomething) ?? answers.filter((answer) => answer.trim() !== "").join("\n\n");
}
