// What the kitchen reads in an agent's answer, and which answer it reads. A background command that ends after an agent's
// final answer starts one more turn, so a run may hold several answers: the newest one that holds something the kitchen
// reads counts alone; when none does, all are kept, oldest first. A short reply never replaces a report. The same parsers
// decide that choice and read the chosen answer.
import { inert } from "./chef-approval.ts";
export type Verdict = { merge: true } | { merge: false; reason: string };
// The last `VERDICT:` line, whatever its spaces or letter case.
const verdictLine = (result: string) => result.split("\n").filter((line) => /^\s*VERDICT\s*:/i.test(line)).at(-1)?.trim();
export function parseVerdict(result: string): Verdict | null {
  const last = verdictLine(result);
  if (last === undefined) return null;
  if (/^VERDICT\s*:\s*merge\b/i.test(last)) return { merge: true };
  const refused = /^VERDICT\s*:\s*refuse\b\s*[—:-]?\s*(.*)$/i.exec(last);
  if (refused === null) return null;
  // The reason is the whole answer when the verdict line alone says little.
  const reason = (refused[1] ?? "").trim();
  return { merge: false, reason: reason.length >= 20 ? reason : result.trim().slice(-1500) };
}
// The tickets a cook's `DEPENDS: #N, #M` names.
export const parseDepends = (result: string): string[] => [...(/^DEPENDS:\s*(.+)$/m.exec(result)?.[1] ?? "").matchAll(/#(\d+)/g)].map((match) => `#${match[1]}`);
// A cook's `PARK: <question>`: a product or design question, for the chef.
export const parsePark = (result: string): string | null => /^PARK:\s*(.+)$/m.exec(result)?.[1] ?? null;
// The files a parked cook waits for: its `FILE: <path in the repo> — <what it is>` lines (a path that leaves the repo or holds a backtick is no file).
export const parseFiles = (result: string): Array<{ path: string; what: string }> =>
  [...result.matchAll(/^FILE:[ \t]*(\S+)[ \t]*(?:[—–-][ \t]*(.*))?$/gm)].map((m) => ({ path: m[1] as string, what: (m[2] ?? "").trim() }))
    .filter(({ path }) => !/^[/\\]|\.\.|[`<>]|^[A-Za-z]:/.test(path));
// What a park for the chef adds to its comment: the branch the chef's files land on, and a line per file the cook waits for.
export const filesMarker = (branch: string, files: Array<{ path: string; what: string }>): string =>
  `\n\n<!-- brigade:files branch=${branch} -->${files.map(({ path, what }) => `\n- \`${path}\` — ${inert(what)}`).join("")}`;
// A cook's `STUCK: <question>`: any other question (access, logs, CI, a budget, a scope, a technical choice), for the supervisor.
export const parseStuck = (result: string): string | null => /^STUCK:\s*(.+)$/m.exec(result)?.[1] ?? null;
// A cook's `DONE:` proof: from that line to the end of the answer.
export const parseDone = (result: string): string | null => {
  const at = result.search(/^DONE:/m);
  return at < 0 ? null : result.slice(at);
};
// A cook's `SKETCHES: <question>` (spec 8.6).
export const parseSketchesQuestion = (result: string): string | null => /^SKETCHES:[ \t]*(.+)$/m.exec(result)?.[1] ?? null;
// The `actions` of the manager's or the supervisor's last ```json block; null when it has none that parses.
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
// The same rule for every role.
export function finalAnswer(answers: string[]): string {
  return answers.findLast(readsSomething) ?? answers.filter((answer) => answer.trim() !== "").join("\n\n");
}
