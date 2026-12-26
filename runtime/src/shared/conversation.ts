// The format of a project's conversation with its second, kept in files of a secret gist (docs/runtime/conversation-channel.md).
// Pure: no `node:` module, only web APIs, so the phone can bundle it. Every file is built from a fixed list of fields, so
// nothing else can reach the gist, and every file read is checked field by field (unknown fields are ignored).

export const FORMAT = 1;
export const MARKER = "brigade-conversation";
export const FILE_MAIN = "brigade-conversation.json";

// Size limits. A text file is read up to MAX_FILE_BYTES; an attachment is a file of its own, encoded in base64 (a gist holds
// text), and its decoded size is at most MAX_ATTACHMENT_BYTES: a phone photo is 2 to 5 MiB, and 5 MiB encoded is 6.7 MB,
// under the 10 MB GitHub serves for a gist file.
export const MAX_FILE_BYTES = 16 * 1024;
export const MAX_TEXT_BYTES = 8 * 1024;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENTS = 4;
export const MAX_FILES = 1000;
const MAX_REASON_BYTES = 1024;

export type Author = "chef" | "second";
export type Where = "phone" | "computer" | "station";
export type Attachment = { name: string; type: string; bytes: number; file: string };
export type Message = { id: string; author: Author; where: Where; at: string; text: string; files: Attachment[]; replyTo: string | null };
export type Claim = { message: string; station: string; at: string };
export type Result = { message: string; state: "answered" | "failed"; answer: string | null; reason: string | null; station: string; at: string };
export type State = { state: "waiting" } | { state: "answered"; answer: string } | { state: "failed"; reason: string };
export type Entry = { message: Message; state: State | null };
export type Conversation = { project: string; entries: Entry[]; unreadable: string[] };

// What a refused write says: the reason is shown as it is.
export class Refused extends Error {}

// Any code host's numeric repository ID: digits only, never a name.
const PROJECT = /^[1-9]\d{0,15}$/;
const ID = /^[0-9a-z]{9}-[0-9a-z]{4,12}$/;
const STATION = /^[a-z0-9][a-z0-9-]{0,39}$/;
const NAME = /^(message|result)-([0-9a-z]{9}-[0-9a-z]{4,12})\.json$/;
const CLAIM_NAME = /^claim-([0-9a-z]{9}-[0-9a-z]{4,12})_([a-z0-9][a-z0-9-]{0,39})\.json$/;
const FILE_NAME = /^file-([0-9a-z]{9}-[0-9a-z]{4,12})-([0-9])\.b64$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const TYPE = /^[a-z0-9][a-z0-9.+-]{0,63}\/[a-z0-9][a-z0-9.+-]{0,63}$/;
const AUTHORS: Author[] = ["chef", "second"];
const WHERES: Where[] = ["phone", "computer", "station"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const byteLength = (text: string): number => new TextEncoder().encode(text).length;
const isTime = (value: unknown): value is string => typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value));
const isString = (value: unknown, max: number): value is string => typeof value === "string" && byteLength(value) <= max;

function parse(text: string): Record<string, unknown> | null {
  if (byteLength(text) > MAX_FILE_BYTES) return null;
  try {
    const file: unknown = JSON.parse(text);
    return isRecord(file) ? file : null;
  } catch {
    return null;
  }
}

export function checkedProject(project: string): string {
  if (!PROJECT.test(project)) throw new Error("a project is named by its repository's numeric ID");
  return project;
}

export function checkedStation(station: string): string {
  if (!STATION.test(station)) throw new Error("a station ID is lower case letters, digits and dashes (40 at most)");
  return station;
}

export const isId = (id: string): boolean => ID.test(id);
export const messageFile = (id: string): string => `message-${id}.json`;
export const resultFile = (id: string): string => `result-${id}.json`;
export const claimFile = (id: string, station: string): string => `claim-${id}_${checkedStation(station)}.json`;
export const attachmentFile = (id: string, index: number): string => `file-${id}-${index}.b64`;

// A new message ID: the time in base 36 (so IDs sort by time), then a random part from the caller.
export function newId(nowMs: number, random: string): string {
  const id = `${Math.max(0, Math.floor(nowMs)).toString(36).padStart(9, "0")}-${random}`;
  if (!ID.test(id)) throw new Error("a message ID is a time and 4 to 12 random letters or digits");
  return id;
}

export function kindOf(name: string): { kind: "message" | "result" | "claim" | "file"; id: string } | null {
  const named = NAME.exec(name);
  if (named !== null) return { kind: named[1] as "message" | "result", id: named[2]! };
  const claim = CLAIM_NAME.exec(name);
  if (claim !== null) return { kind: "claim", id: claim[1]! };
  const file = FILE_NAME.exec(name);
  return file === null ? null : { kind: "file", id: file[1]! };
}

// The marker file: it says which project the gist serves, and that it is a conversation.
export const serializeMain = (project: string, replaced = false): string =>
  JSON.stringify({ format: FORMAT, marker: MARKER, project: checkedProject(project), ...(replaced ? { replaced: true } : {}) });

export function parseMain(text: string): { project: string; replaced: boolean } | null {
  const file = parse(text);
  if (file === null || file.marker !== MARKER || file.format !== FORMAT) return null;
  if (typeof file.project !== "string" || !PROJECT.test(file.project)) return null;
  if (file.replaced !== undefined && typeof file.replaced !== "boolean") return null;
  return { project: file.project, replaced: file.replaced === true };
}

// Strict parsing: every field checked, unknown fields ignored, `null` when the file is not what it should be.
export function parseMessage(text: string): Message | null {
  const file = parse(text);
  if (file === null || typeof file.id !== "string" || !ID.test(file.id)) return null;
  if (!AUTHORS.includes(file.author as Author) || !WHERES.includes(file.where as Where) || !isTime(file.at)) return null;
  if (!isString(file.text, MAX_TEXT_BYTES) || !Array.isArray(file.files) || file.files.length > MAX_ATTACHMENTS) return null;
  const replyTo = file.replyTo ?? null;
  if (replyTo !== null && (typeof replyTo !== "string" || !ID.test(replyTo))) return null;
  if (file.author === "chef" && replyTo !== null) return null;
  const files: Attachment[] = [];
  for (const one of file.files as unknown[]) {
    if (!isRecord(one) || !isString(one.name, 255) || one.name === "" || typeof one.type !== "string" || !TYPE.test(one.type)) return null;
    if (typeof one.bytes !== "number" || !Number.isSafeInteger(one.bytes) || one.bytes < 0 || one.bytes > MAX_ATTACHMENT_BYTES) return null;
    if (typeof one.file !== "string" || FILE_NAME.exec(one.file)?.[1] !== file.id) return null;
    files.push({ name: one.name, type: one.type, bytes: one.bytes, file: one.file });
  }
  return { id: file.id, author: file.author as Author, where: file.where as Where, at: file.at, text: file.text, files, replyTo };
}

export function parseClaim(text: string): Claim | null {
  const file = parse(text);
  if (file === null || typeof file.message !== "string" || !ID.test(file.message)) return null;
  if (typeof file.station !== "string" || !STATION.test(file.station) || !isTime(file.at)) return null;
  return { message: file.message, station: file.station, at: file.at };
}

export function parseResult(text: string): Result | null {
  const file = parse(text);
  if (file === null || typeof file.message !== "string" || !ID.test(file.message)) return null;
  if (typeof file.station !== "string" || !STATION.test(file.station) || !isTime(file.at)) return null;
  if (file.state === "answered") {
    return typeof file.answer === "string" && ID.test(file.answer) ? { message: file.message, state: "answered", answer: file.answer, reason: null, station: file.station, at: file.at } : null;
  }
  if (file.state === "failed") {
    return isString(file.reason, MAX_REASON_BYTES) && file.reason !== "" ? { message: file.message, state: "failed", answer: null, reason: file.reason, station: file.station, at: file.at } : null;
  }
  return null;
}

// Writing: a wrong value throws instead of being written, so what is written always parses.
export function serializeMessage(message: Message): string {
  const text = JSON.stringify({ id: message.id, author: message.author, where: message.where, at: message.at, text: message.text, files: message.files, ...(message.replyTo === null ? {} : { replyTo: message.replyTo }) });
  const checked = parseMessage(text);
  if (checked === null) throw new Error("this is not a message of the conversation");
  return JSON.stringify({ ...checked, replyTo: checked.replyTo ?? undefined });
}

export function serializeClaim(claim: Claim): string {
  const text = JSON.stringify({ message: claim.message, station: claim.station, at: claim.at });
  if (parseClaim(text) === null) throw new Error("this is not a claim");
  return text;
}

export function serializeResult(result: Result): string {
  const text = JSON.stringify({ message: result.message, state: result.state, station: result.station, at: result.at, ...(result.state === "answered" ? { answer: result.answer } : { reason: result.reason }) });
  if (parseResult(text) === null) throw new Error("this is not a result");
  return text;
}

// A file offered by the chef, already encoded in base64 by the sender (the format holds text only).
export type Offered = { name: string; type: string; base64: string };

export function decodedBytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return (base64.length / 4) * 3 - padding;
}

export type NewMessage = { id: string; author: Author; where: Where; at: string; text: string; offered?: Offered[]; replyTo?: string | null };

// Adding a message: the files to write to the gist, or a `Refused` with its reason (text too long, file over the limit...).
export function addMessage(input: NewMessage): Record<string, string> {
  const offered = input.offered ?? [];
  if (offered.length > MAX_ATTACHMENTS) throw new Refused(`a message holds ${MAX_ATTACHMENTS} files at most, this one has ${offered.length}`);
  if (byteLength(input.text) > MAX_TEXT_BYTES) throw new Refused(`the text is over ${MAX_TEXT_BYTES} bytes`);
  const written: Record<string, string> = {};
  const files: Attachment[] = [];
  offered.forEach((one, index) => {
    if (!BASE64.test(one.base64) || one.base64.length % 4 !== 0) throw new Refused(`the file ${one.name} is not valid base64`);
    const bytes = decodedBytes(one.base64);
    if (bytes > MAX_ATTACHMENT_BYTES) throw new Refused(`the file ${one.name} is ${bytes} bytes, over the limit of ${MAX_ATTACHMENT_BYTES} bytes (${MAX_ATTACHMENT_BYTES / 1024 / 1024} MiB)`);
    const file = attachmentFile(input.id, index);
    files.push({ name: one.name, type: one.type, bytes, file });
    written[file] = one.base64;
  });
  try {
    written[messageFile(input.id)] = serializeMessage({ id: input.id, author: input.author, where: input.where, at: input.at, text: input.text, files, replyTo: input.replyTo ?? null });
  } catch {
    throw new Refused("the message is not valid: check its ID, author, place, time and the name and type of each file");
  }
  return written;
}

// Marking a message answered: the answer is a message of the second, and the result closes the chef's message.
export function markAnswered(chef: Message, answer: Omit<NewMessage, "author" | "replyTo">, station: string): Record<string, string> {
  if (chef.author !== "chef") throw new Refused("only a message of the chef is answered");
  const written = addMessage({ ...answer, author: "second", replyTo: chef.id });
  written[resultFile(chef.id)] = serializeResult({ message: chef.id, state: "answered", answer: answer.id, reason: null, station, at: answer.at });
  return written;
}

export function markFailed(chef: Message, reason: string, station: string, at: string): Record<string, string> {
  if (chef.author !== "chef") throw new Refused("only a message of the chef is answered");
  return { [resultFile(chef.id)]: serializeResult({ message: chef.id, state: "failed", answer: null, reason, station, at }) };
}

// The conversation as the gist's files tell it: messages in order (time, then ID), each chef message with its state.
export function readConversation(files: Record<string, string>): Conversation | null {
  const main = files[FILE_MAIN] === undefined ? null : parseMain(files[FILE_MAIN]);
  if (main === null || main.replaced) return null;
  const messages: Message[] = [];
  const results = new Map<string, Result>();
  const unreadable: string[] = [];
  for (const [name, text] of Object.entries(files).slice(0, MAX_FILES)) {
    const known = kindOf(name);
    if (known === null || known.kind === "claim" || known.kind === "file") continue;
    if (known.kind === "message") {
      const message = parseMessage(text);
      if (message === null || message.id !== known.id) unreadable.push(name);
      else messages.push(message);
    } else {
      const result = parseResult(text);
      if (result === null || result.message !== known.id) unreadable.push(name);
      else results.set(known.id, result);
    }
  }
  messages.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const entries = messages.map((message): Entry => {
    if (message.author !== "chef") return { message, state: null };
    const result = results.get(message.id);
    if (result === undefined) return { message, state: { state: "waiting" } };
    return { message, state: result.state === "answered" ? { state: "answered", answer: result.answer! } : { state: "failed", reason: result.reason! } };
  });
  return { project: main.project, entries, unreadable };
}

export function claimsOf(files: Record<string, string>, message: string): Claim[] {
  const claims: Claim[] = [];
  for (const [name, text] of Object.entries(files).slice(0, MAX_FILES)) {
    const known = CLAIM_NAME.exec(name);
    if (known === null || known[1] !== message) continue;
    const claim = parseClaim(text);
    if (claim !== null && claim.message === message && claim.station === known[2]) claims.push(claim);
  }
  return claims;
}

export const CLAIM_TTL_MS = 10 * 60_000;

// The claim that holds a message: the earliest one still alive (a station that died leaves a claim that ends after the TTL), then the lowest station ID.
export function claimWinner(claims: Claim[], nowMs: number): Claim | null {
  const alive = claims.filter((one) => nowMs - Date.parse(one.at) < CLAIM_TTL_MS);
  alive.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.station < b.station ? -1 : a.station > b.station ? 1 : 0));
  return alive[0] ?? null;
}

// Gist IDs compare by length, then by characters.
const lower = (a: string, b: string): number => (a.length !== b.length ? a.length - b.length : a < b ? -1 : a > b ? 1 : 0);

// Several gists for one project: the oldest, then the lowest ID. A date that cannot be read counts as the newest.
export function chooseGist<T extends { id: string; createdAt: string }>(candidates: T[]): T | null {
  const time = (one: T): number => (Number.isNaN(Date.parse(one.createdAt)) ? Infinity : Date.parse(one.createdAt));
  return [...candidates].sort((a, b) => (time(a) === time(b) ? lower(a.id, b.id) : time(a) < time(b) ? -1 : 1))[0] ?? null;
}
