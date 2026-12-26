// The long-term question of a project whose kitchen has no work: a TODO card with no ticket (docs/todo-cards.md). It shows when no
// session of the second is open, the rail and the backlog are empty, and the Direction of the product doc (`## Direction`, its
// `### Next milestones` list) says nothing more. Read from what the board already reads, plus the two files of the code host.
import type { BoardRead } from "./read.ts";
import type { KitchenBoard } from "./kitchen-board.ts";

export type DirectionQuestion = { question: string; derniere: string | null };

// The product doc declared in the bindings of the project's CLAUDE.md: `- **Doc produit** : `<path>``. Null when it names none or an unsafe path.
const BINDING = /\*\*(?:Doc produit|Product doc)\*\*[^`\n]*`([^`\n]+)`/i;
export function productDocPath(claudeMd: string): string | null {
  const path = BINDING.exec(claudeMd)?.[1]?.trim();
  return path === undefined || path === "" || path.startsWith("/") || path.split("/").includes("..") ? null : path;
}

const DONE = /^\s*[-*]\s*(?:\[[xX]\]|~~)/;
const ITEM = /^\s*(?:[-*]|\d+[.)])\s+(\S.*)$/;
const cleanItem = (line: string) => line.replace(/^\s*(?:[-*]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, "").replace(/~~|\*\*/g, "").trim();

// The Direction section of a doc: its next milestones (open items) and the last milestone it names (a done item, or the last item of another milestones list).
export function readDirection(doc: string): { next: string[]; last: string | null } {
  const lines = doc.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Direction\s*$/i.test(line));
  if (start === -1) return { next: [], last: null };
  const end = lines.findIndex((line, at) => at > start && /^##\s/.test(line));
  const next: string[] = [];
  const named: string[] = [];
  let inNext = false;
  let inMilestones = false;
  for (const line of lines.slice(start + 1, end === -1 ? undefined : end)) {
    const heading = /^###\s+(.*?)\s*$/.exec(line);
    if (heading !== null) {
      inNext = /^next milestones$/i.test(heading[1] as string);
      inMilestones = !inNext && /milestone/i.test(heading[1] as string);
      continue;
    }
    if ((!inNext && !inMilestones) || !ITEM.test(line)) continue;
    if (inNext && !DONE.test(line)) next.push(cleanItem(line));
    else named.push(cleanItem(line));
  }
  return { next, last: named.at(-1) ?? null };
}

// The question the second would ask; it names the last milestone when the doc has one. Null when a next milestone is written.
export function directionQuestion(doc: string): DirectionQuestion | null {
  const { next, last } = readDirection(doc);
  if (next.length > 0) return null;
  const after = last === null ? "the current milestone" : `the last milestone (“${last}”)`;
  return { question: `Where does this project go, and for whom? What comes after ${after}?`, derniere: last };
}

// Nothing queued, taken, in pass or parked, no open epic, and no open backlog issue but ideas.
export function kitchenHasNoWork(board: KitchenBoard | undefined): boolean {
  if (board === undefined) return false;
  if ((board.epics ?? []).length > 0) return false;
  return board.columns.every(({ key, cards }) => key === "served" || (key === "backlog" ? cards.every(({ kind }) => kind === "idea") : cards.length === 0));
}

const decode = (content: string) => new TextDecoder().decode(Uint8Array.from(atob(content), (sign) => sign.charCodeAt(0)));
// A file of the repository as text; null when it cannot be read (never a throw).
export type ReadFile = (path: string) => Promise<{ status: number; data: unknown }>;
async function textOf(read: ReadFile, path: string): Promise<string | null> {
  try {
    const answer = await read(path);
    const content = answer.status === 200 && typeof answer.data === "object" && answer.data !== null ? (answer.data as { content?: unknown }).content : undefined;
    return typeof content === "string" ? decode(content) : null;
  } catch {
    return null;
  }
}

// The card of a project, or null: second open, work on the board, a doc that cannot be read, or a next milestone written.
export async function readDirectionQuestion(options: { board: KitchenBoard | undefined; secondOuvert: boolean; lire: ReadFile }): Promise<DirectionQuestion | null> {
  if (options.secondOuvert || !kitchenHasNoWork(options.board)) return null;
  const bindings = await textOf(options.lire, "CLAUDE.md");
  const path = bindings === null ? null : productDocPath(bindings);
  const doc = path === null ? null : await textOf(options.lire, path);
  return doc === null ? null : directionQuestion(doc);
}

// The reading with the card in its facts (`questionDeDirection`), when the project shows it.
export async function withTheDirectionQuestion(readOne: BoardRead, options: { secondOuvert: boolean; lire: ReadFile }): Promise<BoardRead> {
  const asked = await readDirectionQuestion({ board: readOne.faits.kitchenBoard as KitchenBoard | undefined, ...options });
  return asked === null ? readOne : { ...readOne, faits: { ...readOne.faits, questionDeDirection: asked } };
}

// What is written in the second, on one line and without Enter, when the chef opens the card.
export const messageToSecond = (question: string): string => `The direction says nothing more and the kitchen has no work. Ask me the long-term questions, write my answers into the Direction and propose the next tickets. ${question.replace(/[\s\x00-\x1f\x7f]+/g, " ").trim()}`;
