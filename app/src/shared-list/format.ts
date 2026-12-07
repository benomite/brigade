// The files of the shared list gist, and the rules over several gists (spec "What the gist holds"). The phone bundles this
// file: it uses no `node:` module, only web APIs. Every file is built from a fixed list of fields, so nothing else (a name,
// a token) can reach the gist, whatever goes in. No station is written yet: `project-<id>.json` has no `station` field.

export const FORMAT = 1;
export const MARKER = "brigade-shared-list";
export const FILE_MAIN = "brigade.json";
// Size limits: a file over this many bytes is not read; a gist with more files is read up to this many.
export const MAX_FILE_BYTES = 4096;
export const MAX_FILES = 1000;
const MAX_COLORS = 4;

export type Project = { removed: boolean };
export type Look = { colors: string[]; rank: number };

// GitHub's numeric repository ID: digits only, never a name.
const ID = /^[1-9]\d{0,15}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const NAME = /^(project|look)-(\d+)\.json$/;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parse(text: string): Record<string, unknown> | null {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) return null;
  try {
    const file: unknown = JSON.parse(text);
    return isRecord(file) ? file : null;
  } catch {
    return null;
  }
}

function checkedId(id: string): string {
  if (!ID.test(id)) throw new Error("a project ID is GitHub's numeric repository ID");
  return id;
}

export const projectFile = (id: string): string => `project-${checkedId(id)}.json`;
export const lookFile = (id: string): string => `look-${checkedId(id)}.json`;

export function kindOf(name: string): { kind: "project" | "look"; id: string } | null {
  const found = NAME.exec(name);
  return found !== null && ID.test(found[2]!) ? { kind: found[1] as "project" | "look", id: found[2]! } : null;
}

// Strict parsing: every field checked, unknown fields ignored, `null` when the file is not what it should be.
export function parseMain(text: string): { replaced: boolean } | null {
  const file = parse(text);
  if (file === null || file.marker !== MARKER || file.format !== FORMAT) return null;
  if (file.replaced !== undefined && typeof file.replaced !== "boolean") return null;
  return { replaced: file.replaced === true };
}

export function parseProject(text: string): Project | null {
  const file = parse(text);
  return file !== null && typeof file.removed === "boolean" ? { removed: file.removed } : null;
}

export function parseLook(text: string): Look | null {
  const file = parse(text);
  if (file === null || !Array.isArray(file.colors) || file.colors.length > MAX_COLORS) return null;
  if (!file.colors.every((one) => typeof one === "string" && COLOR.test(one))) return null;
  if (typeof file.rank !== "number" || !Number.isSafeInteger(file.rank)) return null;
  return { colors: file.colors as string[], rank: file.rank };
}

// Writing: only the named fields leave, and a wrong value throws instead of being written.
export const serializeMain = (replaced: boolean): string => JSON.stringify({ format: FORMAT, marker: MARKER, ...(replaced ? { replaced: true } : {}) });

export function serializeProject(project: Project): string {
  if (typeof project.removed !== "boolean") throw new Error("`removed` is true or false");
  return JSON.stringify({ removed: project.removed });
}

export function serializeLook(look: Look): string {
  const checked = parseLook(JSON.stringify({ colors: look.colors, rank: look.rank }));
  if (checked === null) throw new Error("a look is up to four colors like #aabbcc and a whole rank");
  return JSON.stringify(checked);
}

// A file taken from another gist, rewritten from its checked fields; `null` for a file this format does not know.
export function normalise(name: string, text: string): string | null {
  const known = kindOf(name);
  if (known === null) return null;
  if (known.kind === "project") {
    const project = parseProject(text);
    return project === null ? null : serializeProject(project);
  }
  const look = parseLook(text);
  return look === null ? null : serializeLook(look);
}

export type Candidate = { id: string; createdAt: string };

// Gist IDs compare by length, then by characters: the lowest ID.
const lower = (a: string, b: string): number => (a.length !== b.length ? a.length - b.length : a < b ? -1 : a > b ? 1 : 0);

// Several gists: the oldest, then the lowest ID. A date that cannot be read counts as the newest.
export function chooseGist<T extends Candidate>(candidates: T[]): T | null {
  const time = (one: T): number => (Number.isNaN(Date.parse(one.createdAt)) ? Infinity : Date.parse(one.createdAt));
  return [...candidates].sort((a, b) => (time(a) === time(b) ? lower(a.id, b.id) : time(a) < time(b) ? -1 : 1))[0] ?? null;
}

// What to copy into the chosen gist: the files that only the others have (the first other to hold a name gives it).
export function filesToCopy(chosen: Record<string, string>, others: Array<Record<string, string>>): Record<string, string> {
  const copied: Record<string, string> = {};
  for (const other of others) {
    for (const [name, text] of Object.entries(other)) {
      if (name in chosen || name in copied) continue;
      const clean = normalise(name, text);
      if (clean !== null) copied[name] = clean;
    }
  }
  return copied;
}
