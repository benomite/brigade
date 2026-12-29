import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repositoryOfTheOrigin } from "../addition.ts";
import { transportOfGh } from "../account/shared-list/transport-gh.ts";
import { conversationChannel } from "../../../runtime/src/shared/conversation-channel.ts";
import { MAX_TEXT_BYTES, type Entry } from "../../../runtime/src/shared/conversation.ts";
import type { Target } from "../../../runtime/src/shared/second/hook-of-the-file.ts";

export const COMPUTER = "computer";
export const SHOWN_AT_MOST = 20;
const TEXT_SHOWN_AT_MOST = 2000;
export const RELAYED_FOR_MS = 10 * 60_000;
const EVENT_OF_BACKGROUND = /^\s*(<task-notification|monitor event)/i;

export type Channel = ReturnType<typeof conversationChannel>;
export type State = { mark?: string; pending?: string; relayed?: { message: string; text: string; at: number } };

export const FOLDER = (): string => join(tmpdir(), "brigade-second-conversation");
const fileOf = (folder: string, name: string): string => join(folder, `${name.replace(/[^\w.-]/g, "_")}.json`);

export function readState(name: string, folder: string = FOLDER()): State {
  try {
    const state = JSON.parse(readFileSync(fileOf(folder, name), "utf8")) as State;
    return typeof state === "object" && state !== null ? state : {};
  } catch {
    return {};
  }
}

export function writeState(name: string, state: State, folder: string = FOLDER()): void {
  mkdirSync(folder, { recursive: true });
  const path = fileOf(folder, name);
  writeFileSync(`${path}.tmp`, JSON.stringify(state));
  renameSync(`${path}.tmp`, path);
}

export function lastAnswerOfTranscript(transcript: string): string {
  let answer: string[] = [];
  for (const line of transcript.split("\n")) {
    let entry: { type?: unknown; message?: { content?: unknown } };
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const content = entry.message?.content;
    if (entry.type === "user") {
      const isPrompt = typeof content === "string" || (Array.isArray(content) && !content.some((block) => block?.type === "tool_result"));
      if (isPrompt) answer = [];
    } else if (entry.type === "assistant" && Array.isArray(content)) {
      const texts = content.flatMap((block) => (block?.type === "text" && typeof block.text === "string" && block.text.trim() !== "" ? [block.text.trim()] : []));
      if (texts.length > 0) answer = texts;
    }
  }
  return answer.join("\n\n");
}

const clip = (text: string, bytes: number): string => (Buffer.byteLength(text) <= bytes ? text : `${Buffer.from(text).subarray(0, bytes).toString("utf8").replace(/�$/, "")}…`);

export function contextOfTheOthers(entries: Entry[], mark: string | undefined, skip?: string): string {
  const fresh = entries.filter((one) => one.message.where !== "computer" && one.message.id !== skip && (mark === undefined || one.message.id > mark)).slice(-SHOWN_AT_MOST);
  if (fresh.length === 0) return "";
  const lines = fresh.map(({ message, state }) => {
    const files = message.files.length === 0 ? "" : ` [files: ${message.files.map((file) => file.name).join(", ")}]`;
    const failed = state?.state === "failed" ? ` [not answered: ${state.reason}]` : "";
    return `- ${message.at}, ${message.author === "chef" ? "the chef" : "the second"} on the ${message.where}:${files}${failed}\n${clip(message.text, TEXT_SHOWN_AT_MOST).replace(/^/gm, "  ")}`;
  });
  return `The chef talks to the same second on the computer, the phone and the stations: what was said elsewhere since your last turn (the project's conversation channel, read by the app; do not read it again):\n${lines.join("\n")}`;
}

const newest = (entries: Entry[], mark: string | undefined): string | undefined => entries.reduce<string | undefined>((top, one) => (top === undefined || one.message.id > top ? one.message.id : top), mark);

export async function onPrompt(channel: Channel, entry: { prompt?: string }, name: string, now: () => number = Date.now, folder: string = FOLDER()): Promise<string> {
  const prompt = entry.prompt?.trim() ?? "";
  if (prompt === "" || EVENT_OF_BACKGROUND.test(prompt)) return "";
  const state = readState(name, folder);
  const notes: string[] = [];
  let message: string | undefined;
  let entries: Entry[] = [];
  try {
    entries = (await channel.read()).conversation?.entries ?? [];
  } catch (error) {
    notes.push(`The conversation channel could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const relayed = state.relayed !== undefined && now() - state.relayed.at < RELAYED_FOR_MS && state.relayed.text.trim() === prompt ? state.relayed : undefined;
  const others = contextOfTheOthers(entries, state.mark, relayed?.message);
  const mark = newest(entries, state.mark);
  try {
    if (relayed !== undefined) message = relayed.message;
    else {
      const posted = await channel.post({ text: prompt });
      message = (await channel.claim(posted)) ? posted : undefined;
    }
  } catch (error) {
    notes.push(`This message was not published to the conversation channel: ${error instanceof Error ? error.message : String(error)}`);
  }
  writeState(name, { ...(mark === undefined ? {} : { mark }), ...(message === undefined ? {} : { pending: message }) }, folder);
  const context = [others, ...notes].filter((part) => part !== "").join("\n\n");
  return context === "" ? "" : JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: context } });
}

export async function onStop(channel: Channel, entry: { transcript_path?: string }, name: string, folder: string = FOLDER()): Promise<void> {
  const state = readState(name, folder);
  if (state.pending === undefined) return;
  let transcript = "";
  try {
    transcript = entry.transcript_path === undefined ? "" : readFileSync(entry.transcript_path, "utf8");
  } catch {}
  const text = clip(lastAnswerOfTranscript(transcript), MAX_TEXT_BYTES - 4);
  try {
    if (text === "") await channel.fail(state.pending, "the computer's second ended its turn without a text answer");
    else await channel.answer(state.pending, { text });
  } catch {
  }
  const { pending: _, ...rest } = state;
  writeState(name, rest, folder);
}

export async function channelOf(options: { gh: string; target: Target; folder: string; now?: () => number; quotaPause?: () => boolean }): Promise<Channel | undefined> {
  const repository = options.target.depot || (await repositoryOfTheOrigin(process.env.BRIGADE_GIT_BIN || "git", options.folder));
  if (repository === undefined) return undefined;
  const transport = transportOfGh({ gh: options.gh, delayMs: 20_000 });
  const project = await transport.repositoryId(repository);
  if (project === null) return undefined;
  return conversationChannel({
    transport,
    project,
    where: "computer",
    station: COMPUTER,
    now: options.now ?? Date.now,
    quotaPause: options.quotaPause ?? (() => false),
    random: () => Math.random().toString(36).slice(2, 10).padEnd(4, "0"),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
}

if (import.meta.main) {
  try {
    const [mode, name = "", depot = "", gh = "gh"] = process.argv.slice(2);
    const entry = JSON.parse(readFileSync(0, "utf8")) as { prompt?: string; transcript_path?: string; cwd?: string };
    const channel = await channelOf({ gh: gh || "gh", target: { nom: name, ...(depot ? { depot } : {}) }, folder: entry.cwd ?? process.cwd() });
    if (channel !== undefined) {
      if (mode === "prompt") {
        const output = await onPrompt(channel, entry, name);
        if (output !== "") process.stdout.write(`${output}\n`);
      } else if (mode === "stop") await onStop(channel, entry, name);
    }
  } catch {}
  process.exit(0);
}
