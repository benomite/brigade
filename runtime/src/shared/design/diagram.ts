import { LIMITS, textProblem } from "./limits.ts";

export type Change = "added" | "removed" | "changed";
export type Part = { id: string; name: string; files: string[]; change?: Change };
export type Link = { from: string; to: string };
export type Side = { parts: Part[]; links: Link[] };
export type Question = { text: string; why: string; answers: string[] };
export type ReviewDiagram = { before: Side; after: Side; question: Question };
type Which = "before" | "after";
type Read = ReviewDiagram | { invalid: string };

const CHANGES: Record<Which, readonly Change[]> = { before: ["removed", "changed"], after: ["added", "changed"] };
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const PATH = /^[\w.-]*(?:\/[\w.-]+)+\.\w+$/;
const UNLIKE = '"before" and "after" must show the same parts, in the same order, with the same names and marks: only a part removed (before) or added (after) differs';
const QUESTION = `"question" must be {"text": one plain sentence, "why": one line, "answers": the pass's recommended answer first, then the others}, from 2 to ${LIMITS.answers} different answers of at most ${LIMITS.answer} characters, each on one line of at most ${LIMITS.line}`;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && textProblem(value) === null;
const isPath = (value: unknown): value is string => isText(value) && !value.startsWith("/") && !value.includes("..");
const isLine = (value: unknown, most: number = LIMITS.line): value is string => isText(value) && !/[\r\n]/.test(value) && value.length <= most;
const isSentence = (value: unknown): value is string => isLine(value) && !value.includes("`") && !/[.!?]\s+\S/.test(value.trim());
const shown = (side: Side, gone: Change) => JSON.stringify(side.parts.filter((part) => part.change !== gone).map(({ id, name, change }) => [id, name, change]));
const wordsOf = (name: string) => name.toLowerCase().match(/[\w/-]+(?:\.[\w-]+)*/g) ?? [];
const isAnswers = (value: unknown): value is string[] => Array.isArray(value) && value.length >= 2 && value.length <= LIMITS.answers && new Set(value.filter((one) => isLine(one, LIMITS.answer))).size === value.length;

function readPart(one: unknown, side: Which, at: string): Part | string {
  if (!isRecord(one)) return `${at} is not an object`;
  if (typeof one.id !== "string" || !ID.test(one.id)) return `${at}: "id" must be letters, digits, ".", "_" or "-"`;
  if (!isText(one.name)) return `${at}: "name" must be text, not blank, without hidden characters`;
  if (!Array.isArray(one.files) || !one.files.every(isPath)) return `${at}: "files" must be a list of paths of the delivery`;
  if (one.change !== undefined && !CHANGES[side].includes(one.change as Change)) return `${at}: "change" must be ${CHANGES[side].join(" or ")} on the ${side} side, or absent`;
  if (one.change !== undefined && one.files.length === 0) return `${at}: a ${one.change} part must name the files of the delivery it stands for`;
  return { id: one.id, name: one.name, files: one.files as string[], ...(one.change === undefined ? {} : { change: one.change as Change }) };
}

function readSide(value: unknown, side: Which): Side | string {
  if (!isRecord(value) || !Array.isArray(value.parts) || !Array.isArray(value.links)) return `"${side}" must have "parts" and "links", both lists`;
  if (value.links.length > LIMITS.links) return `${value.links.length} links in "${side}": at most ${LIMITS.links}`;
  const parts: Part[] = [];
  for (const [i, one] of value.parts.entries()) {
    const part = readPart(one, side, `${side} part ${i + 1}`);
    if (typeof part === "string") return part;
    if (parts.some((other) => other.id === part.id)) return `${side} part ${i + 1}: the id "${part.id}" is used twice`;
    parts.push(part);
  }
  const known = (id: unknown) => parts.some((part) => part.id === id);
  const stray = value.links.findIndex((one) => !isRecord(one) || !known(one.from) || !known(one.to));
  if (stray >= 0) return `${side} link ${stray + 1} must join, by "from" and "to", two parts of "${side}"`;
  return { parts, links: value.links.map(({ from, to }) => ({ from, to })) };
}

function readQuestion(value: unknown): Question | string {
  const { text, why, answers } = isRecord(value) ? value : {};
  return isSentence(text) && isLine(why) && isAnswers(answers) ? { text, why, answers } : QUESTION;
}

export function parseDiagram(text: string): Read {
  if (new TextEncoder().encode(text).length > LIMITS.diagramBytes) return { invalid: `the diagram is over ${LIMITS.diagramBytes} bytes` };
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch (error) {
    return { invalid: `the diagram is not valid JSON: ${error}` };
  }
  if (!isRecord(file)) return { invalid: "the diagram is not a JSON object" };
  const before = readSide(file.before, "before"), after = readSide(file.after, "after"), question = readQuestion(file.question);
  for (const one of [before, after, question]) if (typeof one === "string") return { invalid: one };
  const drawn = { before, after, question } as ReviewDiagram;
  if (shown(drawn.before, "removed") !== shown(drawn.after, "added")) return { invalid: UNLIKE };
  const all = new Set([...drawn.before.parts, ...drawn.after.parts].map((part) => part.id)).size;
  if (all <= LIMITS.parts) return drawn;
  return { invalid: `${all} parts in the diagram, before and after together: at most ${LIMITS.parts}` };
}

export function diagramRefusal(text: string, files: string[]): string | null {
  const drawn = parseDiagram(text);
  if ("invalid" in drawn) return drawn.invalid;
  const parts = [...drawn.before.parts, ...drawn.after.parts];
  const filed = parts.filter(({ name }) => wordsOf(name).some((word) => PATH.test(word) || files.some((file) => `/${file.toLowerCase()}`.endsWith(`/${word}`))));
  if (filed.length > 0) return `parts named by a file: ${[...new Set(filed.map(({ name }) => name))]}; name each part by what it is for the reader (who, what data, which way out), its files go in "files"`;
  const changed = parts.filter((p) => p.change);
  const stray = changed.filter((p) => p.files.some((f) => !files.includes(f)));
  const bare = files.filter((f) => !changed.some((p) => p.files.includes(f)));
  return stray.length + bare.length === 0 ? null : `parts naming a file the delivery does not change: ${stray.map((part) => part.name)}; changed files no changed part covers: ${bare}`;
}

const PREFIX = "<!-- brigade:review-diagram ";
const MARKER = /^<!-- brigade:review-diagram ([A-Za-z0-9+/=]*) -->$/;
const bytesToBase64 = (bytes: Uint8Array) => btoa([...bytes].map((byte) => String.fromCharCode(byte)).join(""));
const base64ToText = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

export const diagramMarker = (diagram: string): string => `${PREFIX}${bytesToBase64(new TextEncoder().encode(diagram).slice(0, LIMITS.diagramBytes + 1))} -->`;

export function readDiagram(body: string): Read | null {
  const found = body.split(/\r?\n/).map((line) => MARKER.exec(line.trimEnd())).findLast(Boolean);
  if (!found) return null;
  try {
    return parseDiagram(base64ToText(found[1] as string));
  } catch {
    return { invalid: "the diagram is not readable" };
  }
}
