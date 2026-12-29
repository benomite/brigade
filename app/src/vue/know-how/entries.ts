export const KNOW_HOW_FILE = ".brigade/know-how.md";
export const KNOW_HOW_DIR = ".brigade/know-how";

export type KnowHowEntry = { section: string; text: string; ticket: number | null; line: number };
const HEADING = /^##\s+(.+?)\s*$/;
const ENTRY = /^-\s+(.*?)\s*$/;
const TICKET = /^(.*?)\s*\(#(\d+)\)$/;
const lineOf = (raw: string) => raw.replace(/\r$/, "");

function entryAt(raw: string): { text: string; ticket: number | null } | null {
  const entry = ENTRY.exec(lineOf(raw));
  if (entry === null || entry[1] === undefined || entry[1] === "") return null;
  const ticket = TICKET.exec(entry[1]);
  if (ticket === null || ticket[1] === "") return { text: entry[1], ticket: null };
  return { text: ticket[1] ?? "", ticket: Number(ticket[2]) };
}

export function parseKnowHow(text: string): KnowHowEntry[] {
  let section = "";
  return text.split("\n").flatMap((raw, line) => {
    const heading = HEADING.exec(lineOf(raw));
    if (heading !== null) {
      section = heading[1] ?? "";
      return [];
    }
    const entry = entryAt(raw);
    return entry === null ? [] : [{ section, text: entry.text, ticket: entry.ticket, line }];
  });
}

function lineToChange(text: string, line: number) {
  const lines = text.split("\n");
  const raw = lines[line];
  const entry = raw === undefined ? null : entryAt(raw);
  if (raw === undefined || entry === null) throw new Error(`line ${line + 1} of ${KNOW_HOW_FILE} is not an entry`);
  return { lines, raw, entry };
}

export function entryText(saisie: unknown): string {
  const text = typeof saisie === "string" ? saisie.trim() : "";
  if (text === "") throw new Error("an entry needs a text");
  if (/[\r\n]/.test(text)) throw new Error("an entry holds in one line");
  if (entryAt(`- ${text}`)?.ticket != null) throw new Error("an entry's text names no ticket: its source ticket is kept");
  return text;
}

export function editEntry(text: string, line: number, newText: string): string {
  const { lines, raw, entry } = lineToChange(text, line);
  const ending = raw.endsWith("\r") ? "\r" : "";
  lines[line] = `- ${entryText(newText)}${entry.ticket === null ? "" : ` (#${entry.ticket})`}${ending}`;
  return lines.join("\n");
}

export function removeEntry(text: string, line: number): string {
  const { lines } = lineToChange(text, line);
  lines.splice(line, 1);
  return lines.join("\n");
}
