// The second of a station: the one that answers the chef when the computer is asleep or off (docs/runtime/the-station-second.md).
// Each kitchen turn of a project it reads the project's conversation channel (shared/conversation-channel.ts, the reading rule and the
// quota pause are the channel's), claims a waiting chef message, runs one turn of the second in its own copy of the project, and writes
// the answer — or `failed` with a reason in one sentence. A turn is a run like the cooks' (kitchen/runs.ts): the kitchen restarts, the
// run goes on, and the next turn finds it. Nothing here names a project, an engine or a code host.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "../worktree-git.ts";
import { readText } from "../read-json.ts";
import { sessionOf } from "../lost-shell.ts";
import { forget, listRuns, startRun, type Finished, type Launch } from "../kitchen/runs.ts";
import { MAX_TEXT_BYTES, type Conversation, type Entry } from "../shared/conversation.ts";
import type { conversationChannel } from "../shared/conversation-channel.ts";
import type { Hooks } from "../shared/second/launch.ts";

export type Channel = Pick<ReturnType<typeof conversationChannel>, "read" | "current" | "waiting" | "claim" | "answer" | "fail" | "attachment">;
// The role of the second and its hooks, as the engine renders them (engine/engine.ts `second`).
export type SecondTurn = { role: string; settings: { hooks?: Hooks } };

// A turn that lasts longer is stopped: a claim older than ten minutes (CLAIM_TTL_MS) is a dead station's, and another station may then
// take the message, so the answer must be written well before.
export const TURN_LIMIT_MS = 8 * 60_000;
// The conversation the second carries on from one message to the next is remembered by its ids, this many at most.
const SEEN_MAX = 500;
// What a turn of the second is calibrated with: it is a judge's work, not a cook's.
export const CALIBRATION = { model: "opus", effort: "medium" };
// Where the files a message carried are put, in the second's own copy.
export const FILES_DIR = ".brigade-second";
// The project's view for the "why are we blocked?" hook, in the second's copy (the hook runs in the agent's own temporary root, not the station's).
export const viewsOf = (state: string): string => join(state, "second", "copy", FILES_DIR, "view");

export type Options = {
  // The kitchen's folder of this project, and its clone.
  state: string; clone: string; base: string;
  git: Git;
  // The channel of the project, or why there is none yet (the repository's ID not read): tried again at the next turn.
  channel: () => Promise<Channel>;
  launch: (kind: "second", cwd: string, write: boolean, calibration: { model: string; effort: string }, input: string, brigade?: boolean, resume?: string, second?: SecondTurn) => Launch;
  finished?: (run: Finished) => void;
  quotaWait: () => number | null;
  turn: SecondTurn;
  // Put the project's open issues where the "why are we blocked" hook reads them (hook-of-blockage.ts); a failure is only logged.
  deposit?: (dir: string) => Promise<void>;
  now?: () => number;
  log: (line: string) => void;
};

type State = { session?: string; seen: string[]; tried: string[]; current?: { message: string; started: number; seen: string[]; stopped?: boolean } };
const EMPTY: State = { seen: [], tried: [] };

const oneSentence = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 300);
// The answer, cut to what a message holds.
export function fit(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= MAX_TEXT_BYTES) return text;
  const cut = "\n… (cut: a message holds 8 KiB)";
  return `${new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, MAX_TEXT_BYTES - new TextEncoder().encode(cut).length)).replace(/�+$/, "")}${cut}`;
}
export const safeName = (name: string): string => name.replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "file";
export const pathOfAttachment = (message: string, index: number, name: string): string => join(FILES_DIR, message, `${index}-${safeName(name)}`);

// The message to answer, and what was said before it that the second has not seen: not in its own conversation yet.
export function unseen(conversation: Conversation, message: string, seen: ReadonlySet<string>): { target: Entry; before: Entry[] } {
  const target = conversation.entries.find((entry) => entry.message.id === message);
  if (target === undefined) throw new Error(`message ${message} is not in the conversation`);
  const at = Date.parse(target.message.at);
  return { target, before: conversation.entries.filter((entry) => entry.message.id !== message && !seen.has(entry.message.id) && Date.parse(entry.message.at) <= at) };
}

// What the second is told for this turn: what was said in the channel since its last turn, then the message to answer. Everything the
// chef wrote reaches it as text, with the path of each file it carried.
export function inputOf(conversation: Conversation, message: string, seen: ReadonlySet<string>): string {
  const line = (entry: Entry) => {
    const { author, where, at, text, files, id } = entry.message;
    const attached = files.map((file, index) => `  file: ${pathOfAttachment(id, index, file.name)} (${file.type}, ${file.bytes} bytes, named ${file.name})`);
    return [`[${at} · ${author} · ${where}]`, text, ...attached].join("\n");
  };
  const { target, before } = unseen(conversation, message, seen);
  return [
    "You are answering the chef on the project's conversation channel, from the station: the computer may be off. Your answer is what the chef reads, in French. The files a message carried are in your working folder, at the paths given.",
    ...(before.length === 0 ? [] : ["", "What was said in the channel since your last turn (on the phone, the computer or the station):", ...before.map(line)]),
    "",
    "The chef's message, to answer now:",
    line(target),
  ].join("\n");
}

// Why a run that ended gives no answer, in one sentence.
export function reasonOf(run: Finished, stopped: boolean): string {
  if (stopped) return `the second's turn took more than ${TURN_LIMIT_MS / 60_000} minutes and was stopped`;
  if (run.end.erreur !== null) return oneSentence(`the second's turn could not run: ${run.end.erreur}`);
  if (run.end.code !== 0) return `the second's turn ended with ${run.end.signal !== null ? `the signal ${run.end.signal}` : `the exit code ${run.end.code}`}`;
  return "the second's turn ended without an answer";
}

export function stationSecond(options: Options) {
  const dir = join(options.state, "second"), runs = join(dir, "runs"), copy = join(dir, "copy"), file = join(dir, "state.json");
  const now = options.now ?? Date.now;
  // The messages another station won, not tried again before their claim runs out (in memory: a restart tries once more).
  const lost = new Map<string, number>();
  const read = (): State => { try { return { ...EMPTY, ...(JSON.parse(readFileSync(file, "utf8")) as State) }; } catch { return { seen: [], tried: [] }; } };
  const keep = (state: State) => { mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify({ ...state, seen: state.seen.slice(-SEEN_MAX), tried: state.tried.slice(-SEEN_MAX) })); };

  // The project's own copy: its base branch, fresh, never the clone the cooks' worktrees hang from.
  async function prepare(): Promise<void> {
    await options.git(options.clone, ["fetch", "--quiet", "origin", options.base]);
    if (!existsSync(join(copy, ".git"))) {
      mkdirSync(dir, { recursive: true });
      await options.git(options.clone, ["worktree", "prune"]);
      await options.git(options.clone, ["worktree", "add", "--detach", "--force", copy, `origin/${options.base}`]);
    } else {
      await options.git(copy, ["checkout", "--quiet", "--force", "--detach", `origin/${options.base}`]);
      await options.git(copy, ["clean", "--quiet", "-fdx"]);
    }
  }

  async function writeFiles(channel: Channel, conversation: Conversation, ids: readonly string[]): Promise<void> {
    for (const entry of conversation.entries.filter((one) => ids.includes(one.message.id))) {
      for (const [index, attached] of entry.message.files.entries()) {
        const base64 = await channel.attachment(entry.message.id, index);
        if (base64 === null) throw new Error(`the file ${attached.name} of message ${entry.message.id} is not in the channel`);
        const target = join(copy, pathOfAttachment(entry.message.id, index, attached.name));
        mkdirSync(join(target, ".."), { recursive: true });
        writeFileSync(target, Buffer.from(base64, "base64"), { mode: 0o600 });
      }
    }
  }

  // A run of the second that ended: its answer is written, or `failed` with the reason.
  async function conclude(channel: Channel, state: State, run: Finished): Promise<void> {
    const current = state.current!;
    try { options.finished?.(run); } catch (error) { options.log(`second: its quota could not be read — ${(error as Error).message}`); }
    const session = sessionOf(join(run.dir, "stream.jsonl"));
    const answer = run.result.trim();
    forget(run);
    const next: State = { ...state, current: undefined };
    try {
      if (current.stopped !== true && run.end.code === 0 && run.end.erreur === null && answer !== "") {
        const written = await channel.answer(current.message, { text: fit(answer) });
        next.seen = [...state.seen, ...current.seen, current.message, written];
        if (session !== undefined) next.session = session;
        options.log(`second: answered ${current.message}`);
      } else {
        const reason = reasonOf(run, current.stopped === true);
        await channel.fail(current.message, reason);
        options.log(`second: ${current.message} failed — ${reason}`);
      }
    } catch (error) {
      options.log(`second: ${current.message} could not be written back — ${(error as Error).message}`);
    }
    keep(next);
  }

  async function begin(channel: Channel, state: State, message: string): Promise<void> {
    const conversation = await channel.current();
    const seen = new Set(state.seen);
    const input = inputOf(conversation, message, seen);
    const { before } = unseen(conversation, message, seen);
    const included = [...before.map((entry) => entry.message.id), message];
    await prepare();
    await writeFiles(channel, conversation, included);
    if (options.deposit !== undefined) await options.deposit(viewsOf(options.state)).catch((error: Error) => options.log(`second: the project's view could not be put — ${error.message}`));
    const launch = options.launch("second", copy, false, CALIBRATION, input, undefined, state.session, options.turn);
    startRun(runs, { kind: "second", issue: null, pr: null, worktree: copy }, launch);
    keep({ ...state, current: { message, started: now(), seen: included.filter((id) => id !== message) } });
    options.log(`second: turn started for ${message}`);
  }

  return {
    async turn(): Promise<void> {
      let state = read();
      const channel = await options.channel();
      if (state.current !== undefined) {
        const { running, finished } = listRuns(runs, options.log);
        const run = [...running, ...finished].find((one) => one.kind === "second");
        if (run !== undefined && "result" in run) return conclude(channel, state, run as Finished);
        const current = state.current;
        if (run !== undefined) {
          if (now() - current.started > TURN_LIMIT_MS && current.stopped !== true) {
            state = { ...state, current: { ...current, stopped: true } };
            keep(state);
            const pid = Number(readText(join(run.dir, "agent.pid"), "").trim());
            if (Number.isInteger(pid) && pid > 0) try { process.kill(pid, "SIGTERM"); } catch {}
            options.log(`second: the turn of ${current.message} took too long, it is stopped`);
          }
          return;
        }
        // Its run is gone (the station lost it): the message is failed, not answered twice.
        const message = current.message;
        try { await channel.fail(message, "the second's turn was lost when the station restarted"); } catch (error) { options.log(`second: ${message} could not be failed — ${(error as Error).message}`); }
        keep({ ...state, current: undefined });
        return;
      }
      // No engine can start an agent while its quota is used up: nothing is read either (the channel is not read during a pause).
      if (options.quotaWait() !== null) return;
      const reading = await channel.read();
      if (reading.status !== "fresh" && reading.status !== "unchanged") return;
      const waiting = channel.waiting().find((entry) => !state.tried.includes(entry.message.id) && (lost.get(entry.message.id) ?? 0) < now());
      if (waiting === undefined) return;
      const message = waiting.message.id;
      if (!(await channel.claim(message))) {
        lost.set(message, now() + 10 * 60_000);
        options.log(`second: ${message} is another station's`);
        return;
      }
      // Tried once: whatever happens next, this message is never taken again by a loop of this station.
      state = { ...state, tried: [...state.tried, message] };
      keep(state);
      try {
        await begin(channel, state, message);
      } catch (error) {
        const reason = oneSentence(`the second's turn could not start: ${(error as Error).message}`);
        options.log(`second: ${message} failed — ${reason}`);
        try { await channel.fail(message, reason); } catch (failure) { options.log(`second: ${message} could not be failed — ${(failure as Error).message}`); }
      }
    },
    // For a test, and for the station's journal: nothing else reads these.
    state: read,
  };
}
