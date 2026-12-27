import { FILE_MAIN, MAX_FILES, Refused, addMessage, attachmentFile, checkedProject, checkedStation, chooseGist, claimFile, claimWinner, claimsOf, isId, markAnswered, markFailed, newId, parseMain, readConversation, serializeClaim, serializeMain, type Conversation, type Entry, type NewMessage, type Offered, type Where } from "./conversation.ts";

export type GistSummary = { id: string; createdAt: string; fileNames: string[] };
export type Reading = { notModified: true } | { notModified?: false; files: Record<string, string>; etag: string | null; truncated?: boolean };
export type Transport = {
  list(): Promise<GistSummary[]>;
  read(id: string, etag: string | null): Promise<Reading | null>;
  create(files: Record<string, string>): Promise<string>;
  update(id: string, files: Record<string, string>): Promise<void>;
};

export type Settings = {
  transport: Transport;
  project: string;
  where: Where;
  now: () => number;
  quotaPause: () => boolean;
  random: () => string;
  sleep: (ms: number) => Promise<void>;
  station?: string;
};

export const READ_EVERY_MS = 60_000;
export const AWAITING_EVERY_MS = 15_000;
export const AWAITING_FOR_MS = 10 * 60_000;
export const SETTLE_MS = 2_000;

export type ReadResult = { status: "fresh" | "unchanged" | "throttled" | "paused" | "no-gist"; conversation: Conversation | null; files: Record<string, string> };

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

  function refuseTruncated(reading: { truncated?: boolean }): void {
    if (reading.truncated === true) throw new Error(`the conversation gist holds more than ${MAX_FILES} files and GitHub returned only the first ones: it needs a rotation, and nothing is read or answered from it`);
  }

  async function readNow(): Promise<ReadResult> {
    lastRead = settings.now();
    if (id === null) {
      id = await find();
      if (id === null) return { status: "no-gist", conversation: null, files: {} };
    }
    const reading = await transport.read(id, cache?.etag ?? null);
    if (reading === null) {
      id = null;
      cache = null;
      return { status: "no-gist", conversation: null, files: {} };
    }
    if (reading.notModified === true) {
      if (cache === null) throw new Error("GitHub answered 304 to a reading that sent no ETag");
      return { status: "unchanged", conversation: cache.conversation, files: cache.files };
    }
    refuseTruncated(reading);
    const conversation = readConversation(reading.files);
    if (conversation === null || conversation.project !== project) {
      id = null;
      cache = null;
      return { status: "no-gist", conversation: null, files: {} };
    }
    cache = { etag: reading.etag, conversation, files: reading.files };
    const waitingSince = conversation.entries.filter((one) => one.state?.state === "waiting").map((one) => Date.parse(one.message.at) + AWAITING_FOR_MS);
    awaitingUntil = waitingSince.length === 0 ? -Infinity : Math.max(...waitingSince);
    return { status: "fresh", conversation, files: reading.files };
  }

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

    async read(): Promise<ReadResult> {
      const every = settings.now() < awaitingUntil ? AWAITING_EVERY_MS : READ_EVERY_MS;
      const status = settings.quotaPause() ? "paused" : settings.now() - lastRead < every ? "throttled" : null;
      if (status !== null) {
        if (lastError !== null) throw lastError;
        return { status, conversation: cache?.conversation ?? null, files: cache?.files ?? {} };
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

    async post(input: { text: string; offered?: Offered[] }): Promise<string> {
      const message = newMessageId();
      const files = addMessage({ id: message, author: "chef", where: settings.where, at: at(), text: input.text, offered: input.offered });
      const held = Object.keys(await freshFiles()).length;
      if (held + Object.keys(files).length > MAX_FILES) throw new Refused(`the conversation gist holds ${held} files, ${MAX_FILES} at most: it needs a rotation before this message`);
      await write(files);
      awaitingUntil = settings.now() + AWAITING_FOR_MS;
      return message;
    },

    waiting(): Entry[] {
      return cache?.conversation.entries.filter((one) => one.state?.state === "waiting") ?? [];
    },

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

    async fail(message: string, reason: string): Promise<void> {
      const station = checkedStation(settings.station ?? "");
      const { files, entry } = await chefMessage(message);
      if (entry.state?.state !== "waiting") throw new Error(`message ${message} is already ${entry.state?.state}`);
      if (claimWinner(claimsOf(files, message), settings.now())?.station !== station) throw new Error(`message ${message} is not claimed by ${station}`);
      await write(markFailed(entry.message, reason, station, at()));
    },

    async current(): Promise<Conversation> {
      const conversation = readConversation(await freshFiles());
      if (conversation === null || conversation.project !== project) throw new Error("the conversation gist is no longer this project's");
      return conversation;
    },

    async attachment(message: string, index: number): Promise<string | null> {
      const files = await freshFiles();
      return files[attachmentFile(message, index)] ?? null;
    },
  };
}
