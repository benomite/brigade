import { LIMITS, textProblem } from "./limits.ts";

export type Change = "added" | "removed" | "changed";
export type Part = { id: string; name: string; files: string[]; change?: Change };
export type Link = { from: string; to: string };
export type Side = { parts: Part[]; links: Link[] };
export type Question = { text: string; recommended: string; why: string; others: string[] };
export type ReviewDiagram = { before: Side; after: Side; question: Question };

const CHANGES: Record<"before" | "after", readonly Change[]> = { before: ["removed", "changed"], after: ["added", "changed"] };
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && textProblem(value) === null;
const isPath = (value: unknown): value is string => isText(value) && !value.startsWith("/") && !value.includes("..");
const isLine = (value: unknown, most: number = LIMITS.line): value is string => isText(value) && !/[\r\n]/.test(value) && value.length <= most;
const isSentence = (value: unknown): value is string => isLine(value) && !value.includes("`") && !/[.!?]\s+\S/.test(value.trim());

function readPart(one: unknown, side: "before" | "after", at: string): Part | string {
  if (!isRecord(one)) return `${at} is not an object`;
  if (typeof one.id !== "string" || !ID.test(one.id)) return `${at}: "id" must be letters, digits, ".", "_" or "-"`;
  if (!isText(one.name)) return `${at}: "name" must be text, not blank, without hidden characters`;
  if (!Array.isArray(one.files) || !one.files.every(isPath)) return `${at}: "files" must be a list of paths of the delivery`;
  if (one.change !== undefined && !CHANGES[side].includes(one.change as Change)) return `${at}: "change" must be ${CHANGES[side].join(" or ")} on the ${side} side, or absent`;
  if (one.change !== undefined && one.files.length === 0) return `${at}: a ${one.change} part must name the files of the delivery it stands for`;
  return { id: one.id, name: one.name, files: one.files as string[], ...(one.change === undefined ? {} : { change: one.change as Change }) };
}

function readSide(value: unknown, side: "before" | "after"): Side | string {
  if (!isRecord(value) || !Array.isArray(value.parts) || !Array.isArray(value.links)) return `"${side}" must have "parts" and "links", both lists`;
  if (value.parts.length < 1 || value.parts.length > LIMITS.parts) return `${value.parts.length} parts in "${side}": from 1 to ${LIMITS.parts}`;
  if (value.links.length > LIMITS.links) return `${value.links.length} links in "${side}": at most ${LIMITS.links}`;
  const parts: Part[] = [];
  for (const [i, one] of value.parts.entries()) {
    const part = readPart(one, side, `${side} part ${i + 1}`);
    if (typeof part === "string") return part;
    if (parts.some((other) => other.id === part.id)) return `${side} part ${i + 1}: the id "${part.id}" is used twice`;
    parts.push(part);
  }
  const links: Link[] = [];
  for (const [i, one] of value.links.entries()) {
    if (!isRecord(one) || typeof one.from !== "string" || typeof one.to !== "string") return `${side} link ${i + 1} must have "from" and "to"`;
    if (![one.from, one.to].every((id) => parts.some((part) => part.id === id))) return `${side} link ${i + 1} joins a part that is not in "${side}"`;
    links.push({ from: one.from, to: one.to });
  }
  return { parts, links };
}

function sameParts(before: Side, after: Side): string | null {
  const shown = (side: Side, gone: Change) => side.parts.filter((part) => part.change !== gone).map((part) => JSON.stringify([part.id, part.name, part.change ?? null]));
  const [was, is] = [shown(before, "removed"), shown(after, "added")];
  if (was.join() !== is.join()) return '"before" and "after" must show the same parts, in the same order, with the same names and marks: only a part removed (before) or added (after) differs';
  const all = before.parts.length + after.parts.length - is.length;
  return all > LIMITS.parts ? `${all} parts in the diagram, before and after together: at most ${LIMITS.parts}` : null;
}

function readQuestion(value: unknown): Question | string {
  if (!isRecord(value) || !isSentence(value.text)) return `"question" must have a "text" of one plain sentence, on one line, at most ${LIMITS.line} characters`;
  const { recommended, why, others } = value;
  if (!isLine(recommended, LIMITS.answer)) return `"recommended" must be the answer the pass recommends, on one line, at most ${LIMITS.answer} characters`;
  if (!isLine(why)) return `"why" must say in one line, at most ${LIMITS.line} characters, why the pass recommends its answer`;
  if (!Array.isArray(others) || others.length < 1 || others.length >= LIMITS.answers || !others.every((one) => isLine(one, LIMITS.answer))) return `"others" must be from 1 to ${LIMITS.answers - 1} other answers, each on one line, at most ${LIMITS.answer} characters`;
  if (new Set([recommended, ...others]).size !== others.length + 1) return '"recommended" and "others" must differ from one another';
  return { text: value.text, recommended, why, others: others as string[] };
}

export function parseDiagram(text: string): ReviewDiagram | { invalid: string } {
  if (new TextEncoder().encode(text).length > LIMITS.diagramBytes) return { invalid: `the diagram is over ${LIMITS.diagramBytes} bytes` };
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch (error) {
    return { invalid: `the diagram is not valid JSON: ${(error as Error).message}` };
  }
  if (!isRecord(file)) return { invalid: "the diagram is not a JSON object" };
  const before = readSide(file.before, "before"), after = readSide(file.after, "after"), question = readQuestion(file.question);
  for (const one of [before, after, question]) if (typeof one === "string") return { invalid: one };
  const unlike = sameParts(before as Side, after as Side);
  if (unlike !== null) return { invalid: unlike };
  return { before: before as Side, after: after as Side, question: question as Question };
}

const PATH = /^[\w.-]*(?:\/[\w.-]+)+\.\w+$/;
const wordsOf = (name: string) => name.split(/[\s,;:()[\]{}"'`]+/).map((word) => word.replace(/[.!?]+$/, "").toLowerCase());
const namedByAFile = (name: string, files: string[]) => {
  const fileNames = new Set(files.flatMap((file) => [file, file.split("/").at(-1) as string]).map((file) => file.toLowerCase()));
  return wordsOf(name).some((word) => fileNames.has(word) || PATH.test(word));
};

export function diagramRefusal(text: string, files: string[]): string | null {
  const drawn = parseDiagram(text);
  if ("invalid" in drawn) return drawn.invalid;
  const { before, after } = drawn;
  const filed = [...new Set([...before.parts, ...after.parts].filter((part) => namedByAFile(part.name, files)).map((part) => part.name))];
  if (filed.length > 0) return `parts named by a file: ${filed}; name each part by what it is for the reader (who, what data, which way out), its files go in "files"`;
  const parts = [...before.parts, ...after.parts].filter((p) => p.change);
  const stray = parts.filter((p) => p.files.some((f) => !files.includes(f)));
  const bare = files.filter((f) => !parts.some((p) => p.files.includes(f)));
  return stray.length + bare.length === 0 ? null : `parts naming a file the delivery does not change: ${stray.map((part) => part.name)}; changed files no changed part covers: ${bare}`;
}

const PREFIX = "<!-- brigade:review-diagram ";
const MARKER = /^<!-- brigade:review-diagram ([A-Za-z0-9+/=]*) -->$/;
const bytesToBase64 = (bytes: Uint8Array) => btoa([...bytes].map((byte) => String.fromCharCode(byte)).join(""));
const base64ToText = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));

export const diagramMarker = (diagram: string): string => `${PREFIX}${bytesToBase64(new TextEncoder().encode(diagram).slice(0, LIMITS.diagramBytes + 1))} -->`;

export function readDiagram(body: string): ReviewDiagram | { invalid: string } | null {
  const found = body.split(/\r?\n/).map((line) => MARKER.exec(line.trimEnd())).findLast(Boolean);
  if (!found) return null;
  try {
    return parseDiagram(base64ToText(found[1] as string));
  } catch {
    return { invalid: "the diagram is not readable" };
  }
}
