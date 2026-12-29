import { LIMITS, textProblem } from "./limits.ts";

export type Change = "added" | "removed" | "changed";
export type Part = { id: string; name: string; files: string[]; change?: Change };
export type Link = { from: string; to: string };
export type Side = { parts: Part[]; links: Link[] };
export type Question = { text: string; answers: string[] };
export type ReviewDiagram = { before: Side; after: Side; question: Question };

const CHANGES: Record<"before" | "after", readonly Change[]> = { before: ["removed", "changed"], after: ["added", "changed"] };
const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && textProblem(value) === null;
const isPath = (value: unknown): value is string => isText(value) && !value.startsWith("/") && !value.includes("..");

function readPart(one: unknown, side: "before" | "after", at: string): Part | string {
  if (!isRecord(one)) return `${at} is not an object`;
  if (typeof one.id !== "string" || !ID.test(one.id)) return `${at}: "id" must be letters, digits, ".", "_" or "-"`;
  if (!isText(one.name)) return `${at}: "name" must be text, not blank, without hidden characters`;
  if (!Array.isArray(one.files) || !one.files.every(isPath)) return `${at}: "files" must be a list of paths of the delivery`;
  if (one.files.length > LIMITS.partFiles) return `${at}: ${one.files.length} files: at most ${LIMITS.partFiles}`;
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

function readQuestion(value: unknown): Question | string {
  if (!isRecord(value) || !isText(value.text)) return '"question" must have a "text" that is text, not blank';
  const { answers } = value;
  if (!Array.isArray(answers) || answers.length < 2 || answers.length > LIMITS.answers || !answers.every(isText)) return `"answers" must be from 2 to ${LIMITS.answers} texts, not blank`;
  if (new Set(answers).size !== answers.length) return '"answers" must differ from one another';
  return { text: value.text, answers: answers as string[] };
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
  return { before: before as Side, after: after as Side, question: question as Question };
}

export function diagramMismatch(diagram: ReviewDiagram, changed: readonly string[]): string | null {
  const parts = [...diagram.before.parts, ...diagram.after.parts].filter((part) => part.change !== undefined);
  const named = new Set(parts.flatMap((part) => part.files));
  const unchanged = [...new Set(parts.filter((part) => part.files.some((file) => !changed.includes(file))).map((part) => `"${part.name}" (${part.files.filter((file) => !changed.includes(file)).join(", ")})`))];
  const uncovered = changed.filter((file) => !named.has(file));
  const problems = [
    unchanged.length === 0 ? "" : `parts naming a file the delivery does not change: ${unchanged.join("; ")}`,
    uncovered.length === 0 ? "" : `changed files no changed part covers: ${uncovered.join(", ")}`,
  ].filter(Boolean);
  return problems.length === 0 ? null : `the diagram does not match the delivery: ${problems.join("; ")}`;
}

const PREFIX = "<!-- brigade:review-diagram ";
const MARKER = /^<!-- brigade:review-diagram ([A-Za-z0-9+/=]*) -->$/;
const bytesToBase64 = (bytes: Uint8Array) => btoa([...bytes].map((byte) => String.fromCharCode(byte)).join(""));
const base64ToText = (base64: string) => new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));

export const diagramMarker = (diagram: string): string => `${PREFIX}${bytesToBase64(new TextEncoder().encode(diagram).slice(0, LIMITS.diagramBytes + 1))} -->`;

export function readDiagram(body: string): ReviewDiagram | { invalid: string } | null {
  const found = body.split(/\r?\n/).findLast((line) => MARKER.test(line.trimEnd()));
  if (found === undefined) return null;
  try {
    return parseDiagram(base64ToText((MARKER.exec(found.trimEnd()) as RegExpExecArray)[1] as string));
  } catch {
    return { invalid: "the diagram is not readable" };
  }
}
