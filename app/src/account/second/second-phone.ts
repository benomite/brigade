import { conversationChannel, AWAITING_EVERY_MS, AWAITING_FOR_MS, READ_EVERY_MS } from "../../../../runtime/src/shared/conversation-channel.ts";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS, Refused, decodedBytes, type Conversation, type Offered } from "../../../../runtime/src/shared/conversation.ts";
import type { MessageOfSecond, SecondOfPhone } from "../../../../runtime/src/shared/second-of-phone.ts";
import { available } from "../../station-freshness.ts";
import { object, type CallGitHub } from "../board/client.ts";
import { transportOfPhoneChannel, type ReadRaw, type Write } from "./transport-phone.ts";

const FILE_STATION = "brigade-station.json";

export type Options = {
  appeler: CallGitHub;
  ecrire: Write;
  lireBrut: ReadRaw;
  depot: (project: string) => string | undefined;
  pauseJusqua: () => number | null;
  maintenant: () => number;
  dire: (project: string, state: SecondOfPhone) => void;
  hasard?: () => string;
  planifier: (doIt: () => void, ms: number) => () => void;
};

const saysOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).trim().split("\n")[0]?.replace(/[.\s]+$/, "") ?? "";
const randomPart = () => Array.from({ length: 8 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

const LIMIT = { octets: MAX_ATTACHMENT_BYTES, pieces: MAX_ATTACHMENTS };
const THUMBNAIL_TYPE = /^image\/(png|jpeg|gif|webp)$/;
const thumbnailOf = (type: string, base64: string | undefined): { vignette?: string } => (base64 !== undefined && THUMBNAIL_TYPE.test(type) ? { vignette: `data:${type};base64,${base64}` } : {});

function messagesOf(conversation: Conversation | null, files: Record<string, string>): MessageOfSecond[] {
  return (conversation?.entries ?? []).map(({ message, state }) => ({
    id: message.id,
    de: message.author,
    ou: message.where,
    at: message.at,
    texte: message.text,
    ...(message.files.length === 0 ? {} : { pieces: message.files.map((one) => ({ nom: one.name, octets: one.bytes, ...thumbnailOf(one.type, files[one.file]) })) }),
    ...(message.author === "chef" && state !== null ? { etat: state.state, ...(state.state === "failed" ? { raison: state.reason } : {}) } : {}),
  }));
}

export function openTheSecondOfPhone(options: Options) {
  const schedule = options.planifier;
  type Held = { channel: ReturnType<typeof conversationChannel>; state: SecondOfPhone; reading?: Promise<void> };
  const held = new Map<string, Held>();
  const ids = new Map<string, string>();
  const stationMemory = new Map<string, { etag: string | null; text: string }>();
  let watched: string | undefined;
  let cancel: (() => void) | undefined;

  async function idOf(project: string): Promise<string> {
    const known = ids.get(project);
    if (known !== undefined) return known;
    const repository = options.depot(project);
    if (repository === undefined) throw new Error(`this phone has not read which repository ${project} is: read it again`);
    const answer = await options.appeler(`/repos/${repository}`);
    const id = object(answer.data)?.id;
    if (answer.status !== 200 || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new Error(`GitHub did not give the ID of ${repository} (HTTP ${answer.status}): the conversation needs it`);
    ids.set(project, String(id));
    return String(id);
  }

  async function holdOf(project: string): Promise<Held> {
    const known = held.get(project);
    if (known !== undefined) return known;
    const channel = conversationChannel({
      transport: transportOfPhoneChannel(options.appeler, options.ecrire, options.lireBrut),
      project: await idOf(project),
      where: "phone",
      now: options.maintenant,
      quotaPause: () => options.pauseJusqua() !== null,
      random: options.hasard ?? randomPart,
      sleep: async () => undefined,
    });
    const made: Held = { channel, state: { projet: project, lue: false, messages: [], attend: false, limite: LIMIT } };
    held.set(project, made);
    return made;
  }

  const tell = (one: Held) => options.dire(one.state.projet, one.state);

  async function stationRuns(project: string): Promise<boolean | undefined> {
    const repository = options.depot(project);
    if (repository === undefined) return undefined;
    const gists = await options.appeler("/gists?per_page=100&page=1");
    if (gists.status !== 200 || !Array.isArray(gists.data)) return undefined;
    let found = false;
    for (const gist of gists.data) {
      const id = object(gist)?.id;
      if (typeof id !== "string" || !(FILE_STATION in (object(object(gist)?.files) ?? {}))) continue;
      const before = stationMemory.get(id);
      const answer = await options.appeler(`/gists/${encodeURIComponent(id)}`, before?.etag == null ? undefined : { "If-None-Match": before.etag });
      let text = before?.text;
      if (answer.status === 200) {
        const content = object(object(object(answer.data)?.files)?.[FILE_STATION])?.content;
        text = typeof content === "string" ? content : undefined;
        stationMemory.set(id, { etag: answer.etag ?? null, text: text ?? "" });
      } else if (answer.status !== 304) return undefined;
      if (text === undefined || text === "") continue;
      let station: Record<string, unknown> | null = null;
      try {
        station = object(JSON.parse(text));
      } catch {
        continue;
      }
      const lastSeen = station?.signeDeVie;
      const projects = station?.projets;
      if (station === null || station.brigade !== "station" || station.cuisine === false || typeof lastSeen !== "string" || !Array.isArray(projects)) continue;
      if (!projects.some((one) => typeof one === "string" && (one.toLowerCase() === repository.toLowerCase() || one === project))) continue;
      const refreshMs = typeof station.cadenceMs === "number" && station.cadenceMs > 0 ? station.cadenceMs : 60_000;
      const stoppedAt = typeof station.arreteeLe === "string" ? station.arreteeLe : null;
      if (available({ lastSeen, stoppedAt, refreshMs }, options.maintenant())) found = true;
    }
    return found;
  }

  async function readNow(project: string): Promise<void> {
    const one = await holdOf(project);
    try {
      const read = await one.channel.read();
      const until = options.pauseJusqua();
      const messages = read.conversation !== null ? messagesOf(read.conversation, read.files) : read.status === "no-gist" ? [] : one.state.messages;
      const { lecture: _failed, pause: _paused, ...kept } = one.state;
      const next: SecondOfPhone = { ...kept, lue: true, messages, attend: messages.some(({ de, etat, at }) => de === "chef" && etat === "waiting" && options.maintenant() - Date.parse(at) < AWAITING_FOR_MS), ...(until === null ? {} : { pause: new Date(until).toISOString() }) };
      if (until === null && read.status !== "throttled") {
        const runs = await stationRuns(project).catch(() => undefined);
        if (runs === undefined) delete next.sansStation;
        else next.sansStation = !runs;
      }
      one.state = next;
    } catch (error) {
      one.state = { ...one.state, lecture: `the conversation could not be read from GitHub: ${saysOf(error)}` };
    }
    tell(one);
  }

  function read(project: string): Promise<void> {
    const running = held.get(project)?.reading;
    if (running !== undefined) return running;
    const doing = readNow(project)
      .catch((error: unknown) => {
        const state: SecondOfPhone = { ...(held.get(project)?.state ?? { projet: project, lue: false, messages: [], attend: false }), lecture: saysOf(error) };
        options.dire(project, state);
      })
      .finally(() => {
        const one = held.get(project);
        if (one !== undefined) delete one.reading;
        if (watched === project) plan(project);
      });
    const one = held.get(project);
    if (one !== undefined) one.reading = doing;
    return doing;
  }

  function plan(project: string): void {
    cancel?.();
    const awaiting = held.get(project)?.state.attend === true;
    cancel = schedule(() => void read(project), awaiting ? AWAITING_EVERY_MS : READ_EVERY_MS);
  }

  return {
    regarder(project: string | undefined): Promise<void> {
      cancel?.();
      cancel = undefined;
      watched = project;
      return project === undefined ? Promise.resolve() : read(project);
    },
    etat: (project: string): SecondOfPhone | undefined => held.get(project)?.state,
    async envoyer(project: string, text: string, pieces: Offered[] = []): Promise<SecondOfPhone> {
      let one: Held;
      try {
        one = await holdOf(project);
      } catch (error) {
        const state: SecondOfPhone = { projet: project, lue: false, messages: [], attend: false, envoi: { texte: text, raison: saysOf(error) } };
        options.dire(project, state);
        return state;
      }
      one.state = { ...one.state, enEnvoi: text };
      delete one.state.envoi;
      tell(one);
      try {
        const id = await one.channel.post({ text, offered: pieces });
        const at = new Date(options.maintenant()).toISOString();
        const sent: MessageOfSecond = { id, de: "chef", ou: "phone", at, texte: text, etat: "waiting", ...(pieces.length === 0 ? {} : { pieces: pieces.map((one) => ({ nom: one.name, octets: decodedBytes(one.base64), ...thumbnailOf(one.type, one.base64) })) }) };
        one.state = { ...one.state, messages: [...one.state.messages, sent], attend: true };
        delete one.state.enEnvoi;
      } catch (error) {
        const reason = error instanceof Refused ? error.message : `the message did not reach GitHub: ${saysOf(error)}`;
        one.state = { ...one.state, envoi: { texte: text, raison: reason } };
        delete one.state.enEnvoi;
      }
      tell(one);
      if (watched === project) plan(project);
      return one.state;
    },
  };
}
