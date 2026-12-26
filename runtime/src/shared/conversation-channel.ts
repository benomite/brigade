// A project's conversation gist over a transport the caller injects: the station's, the computer's and the phone's differ, the
// rules do not (docs/runtime/conversation-channel.md). No `node:` module, so the phone can bundle it.
import { FILE_MAIN, MAX_FILES, Refused, addMessage, attachmentFile, checkedProject, checkedStation, chooseGist, claimFile, claimWinner, claimsOf, isId, markAnswered, markFailed, newId, parseMain, readConversation, serializeClaim, serializeMain, type Conversation, type Entry, type NewMessage, type Offered, type Where } from "./conversation.ts";

export type GistSummary = { id: string; createdAt: string; fileNames: string[] };
// `files` holds every file's whole content: the transport follows a file's `raw_url` when GitHub cuts its content (an attachment
// is megabytes). `truncated` is GitHub's top-level flag: the gist holds more than 300 files and only the first were returned.
export type Reading = { notModified: true } | { notModified?: false; files: Record<string, string>; etag: string | null; truncated?: boolean };
export type Transport = {
  list(): Promise<GistSummary[]>;
  // `null`: the gist is gone. With an ETag, a 304 answers `notModified` and costs no quota.
  read(id: string, etag: string | null): Promise<Reading | null>;
  // A secret gist, never a public one.
  create(files: Record<string, string>): Promise<string>;
  // Only the files named; there is no way to delete one.
  update(id: string, files: Record<string, string>): Promise<void>;
};

export type Settings = {
  transport: Transport;
  // The numeric ID of the project's repository, whatever the code host.
  project: string;
  where: Where;
  now: () => number;
  // True during a quota pause: nothing is read.
  quotaPause: () => boolean;
  // The writer's own random part of an ID (4 to 12 letters or digits).
  random: () => string;
  // A claim is read back after this wait, so a claim written at the same time by another station is seen.
  sleep: (ms: number) => Promise<void>;
  // The station's ID, for a station only.
  station?: string;
};

export const READ_EVERY_MS = 60_000;
// While an answer is awaited the gist is read this often: a 304 costs no quota, and nothing is read during a quota pause.
export const AWAITING_EVERY_MS = 15_000;
// An answer is awaited for this long after the chef writes, then the reading goes back to once a minute.
export const AWAITING_FOR_MS = 10 * 60_000;
export const SETTLE_MS = 2_000;

export type ReadResult = { status: "fresh" | "unchanged" | "throttled" | "paused" | "no-gist"; conversation: Conversation | null };

export function conversationChannel(settings: Settings) {
  const { transport } = settings;
  const project = checkedProject(settings.project);
  let id: string | null = null;
  let cache: { etag: string | null; conversation: Conversation; files: Record<string, string> } | null = null;
  let lastRead = -Infinity;
  let lastError: unknown = null;
  let awaitingUntil = -Infinity;

  const newMessageId = (): string => newId(settings.now(), settings.random());
  const at = (): string => new Date(settings.now()).toISOString();

  // The gists that carry this project's marker, then the rule for several: the oldest, then the lowest ID.
  async function find(): Promise<string | null> {
    const live: Array<{ id: string; createdAt: string }> = [];
    for (const gist of await transport.list()) {
      if (!gist.fileNames.includes(FILE_MAIN)) continue;
      const reading = await transport.read(gist.id, null);
      if (reading === null || reading.notModified === true) continue;
      const main = reading.files[FILE_MAIN] === undefined ? null : parseMain(reading.files[FILE_MAIN]);
      if (main !== null && !main.replaced && main.project === project) live.push({ id: gist.id, createdAt: gist.createdAt });
    }
    return chooseGist(live)?.id ?? null;
  }

  // The gist to write to: found, or created now (only a write needs one), then found again in case another device created one too.
  async function forWriting(): Promise<string> {
    if (id === null) {
      let found = await find();
      if (found === null) {
        await transport.create({ [FILE_MAIN]: serializeMain(project) });
        found = await find();
        if (found === null) throw new Error("the conversation gist was created but is not in the list of your gists");
      }
      id = found;
    }
    return id;
  }

  async function write(files: Record<string, string>): Promise<void> {
    await transport.update(await forWriting(), files);
    cache = null;
  }

  // With files missing, a result would look absent and an answered message would wait again: nothing is judged on such a reading.
  function refuseTruncated(reading: { truncated?: boolean }): void {
    if (reading.truncated === true) throw new Error(`the conversation gist holds more than ${MAX_FILES} files and GitHub returned only the first ones: it needs a rotation, and nothing is read or answered from it`);
  }

  async function readNow(): Promise<ReadResult> {
    lastRead = settings.now();
    if (id === null) {
      id = await find();
      if (id === null) return { status: "no-gist", conversation: null };
    }
    const reading = await transport.read(id, cache?.etag ?? null);
    if (reading === null) {
      id = null;
      cache = null;
      return { status: "no-gist", conversation: null };
    }
    if (reading.notModified === true) {
      if (cache === null) throw new Error("GitHub answered 304 to a reading that sent no ETag");
      return { status: "unchanged", conversation: cache.conversation };
    }
    refuseTruncated(reading);
    const conversation = readConversation(reading.files);
    if (conversation === null || conversation.project !== project) {
      // Replaced, or not this project's: look again at the next reading.
      id = null;
      cache = null;
      return { status: "no-gist", conversation: null };
    }
    cache = { etag: reading.etag, conversation, files: reading.files };
    // An answer is awaited while a chef message waits and is younger than AWAITING_FOR_MS.
    const waitingSince = conversation.entries.filter((one) => one.state?.state === "waiting").map((one) => Date.parse(one.message.at) + AWAITING_FOR_MS);
    awaitingUntil = waitingSince.length === 0 ? -Infinity : Math.max(...waitingSince);
    return { status: "fresh", conversation };
  }

  // The files of the gist now, never from the cache: a claim is judged on what was written, not on what was read a minute ago.
  async function freshFiles(): Promise<Record<string, string>> {
    const reading = await transport.read(await forWriting(), null);
    if (reading === null || reading.notModified === true) throw new Error("the conversation gist is no longer on GitHub");
    refuseTruncated(reading);
    return reading.files;
  }

  async function chefMessage(message: string): Promise<{ files: Record<string, string>; entry: Entry }> {
    if (!isId(message)) throw new Error("a message ID is a time and a random part");
    const files = await freshFiles();
    const entry = readConversation(files)?.entries.find((one) => one.message.id === message);
    if (entry === undefined || entry.message.author !== "chef") throw new Error(`message ${message} is not a message of the chef in this conversation`);
    return { files, entry };
  }

  return {
    find,

    // Reading once a minute, with the ETag; every `AWAITING_EVERY_MS` while an answer is awaited; never during a quota pause.
    async read(): Promise<ReadResult> {
      const every = settings.now() < awaitingUntil ? AWAITING_EVERY_MS : READ_EVERY_MS;
      const status = settings.quotaPause() ? "paused" : settings.now() - lastRead < every ? "throttled" : null;
      if (status !== null) {
        // The last real reading, whichever reader made it: its error is shown to every reader.
        if (lastError !== null) throw lastError;
        return { status, conversation: cache?.conversation ?? null };
      }
      try {
        const result = await readNow();
        lastError = null;
        return result;
      } catch (error) {
        lastError = error;
        throw error;
      }
    },

    // The chef writes: the message waits until a station answers it. Throws `Refused` for a text or a file over the limit.
    async post(input: { text: string; offered?: Offered[] }): Promise<string> {
      const message = newMessageId();
      const files = addMessage({ id: message, author: "chef", where: settings.where, at: at(), text: input.text, offered: input.offered });
      const held = Object.keys(await freshFiles()).length;
      if (held + Object.keys(files).length > MAX_FILES) throw new Refused(`the conversation gist holds ${held} files, ${MAX_FILES} at most: it needs a rotation before this message`);
      await write(files);
      awaitingUntil = settings.now() + AWAITING_FOR_MS;
      return message;
    },

    // The chef messages no one has answered yet, oldest first (from the last reading).
    waiting(): Entry[] {
      return cache?.conversation.entries.filter((one) => one.state?.state === "waiting") ?? [];
    },

    // A station takes a waiting message: its claim is written to its own file, waited for, then every claim is read back; the
    // earliest live claim wins (then the lowest station ID), so two stations never both hold the same message.
    async claim(message: string): Promise<boolean> {
      const station = checkedStation(settings.station ?? "");
      const before = (await chefMessage(message)).entry;
      if (before.state?.state !== "waiting") return false;
      await write({ [claimFile(message, station)]: serializeClaim({ message, station, at: at() }) });
      await settings.sleep(SETTLE_MS);
      const { files, entry } = await chefMessage(message);
      if (entry.state?.state !== "waiting") return false;
      return claimWinner(claimsOf(files, message), settings.now())?.station === station;
    },

    // The winner of the claim writes the answer: a message of the second and the result, in one write. It reads again first, so a
    // claim that went stale (past its TTL) and was taken over by another station never answers a second time.
    async answer(message: string, input: { text: string; offered?: Offered[] }): Promise<string> {
      const station = checkedStation(settings.station ?? "");
      const { files, entry } = await chefMessage(message);
      if (entry.state?.state !== "waiting") throw new Error(`message ${message} is already ${entry.state?.state}`);
      if (claimWinner(claimsOf(files, message), settings.now())?.station !== station) throw new Error(`message ${message} is not claimed by ${station}`);
      const answer = newMessageId();
      const answerInput: Omit<NewMessage, "author" | "replyTo"> = { id: answer, where: settings.where, at: at(), text: input.text, offered: input.offered };
      await write(markAnswered(entry.message, answerInput, station));
      return answer;
    },

    // The winner of the claim gives up with a reason; the chef sees it and may write again.
    async fail(message: string, reason: string): Promise<void> {
      const station = checkedStation(settings.station ?? "");
      const { files, entry } = await chefMessage(message);
      if (entry.state?.state !== "waiting") throw new Error(`message ${message} is already ${entry.state?.state}`);
      if (claimWinner(claimsOf(files, message), settings.now())?.station !== station) throw new Error(`message ${message} is not claimed by ${station}`);
      await write(markFailed(entry.message, reason, station, at()));
    },

    // The conversation as it is written now, never from the cache (a write empties it): what an answering station tells its second.
    async current(): Promise<Conversation> {
      const conversation = readConversation(await freshFiles());
      if (conversation === null || conversation.project !== project) throw new Error("the conversation gist is no longer this project's");
      return conversation;
    },

    // A file of a message, as base64 (read when the chef opens it, never with the list).
    async attachment(message: string, index: number): Promise<string | null> {
      const files = await freshFiles();
      return files[attachmentFile(message, index)] ?? null;
    },
  };
}
