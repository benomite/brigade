// A chef message that waits in the channel (said on the phone) is answered once, by one second: while the app runs and the
// computer's second is open for the project, the computer takes it with the same claim a station uses (docs/runtime/
// conversation-channel.md § Answered once) — the earliest claim wins, so the computer's second or a station answers, never both.
// The winner writes the message into the second and presses Enter (a message from the phone, not a button: buttons never send);
// the second's `UserPromptSubmit` hook (conversation.ts) then finds the message is the one the computer holds, and publishes the
// answer at `Stop`. A second that is busy, or whose input is not empty, is never written into: the message is not taken, a
// station answers it.
import type { Channel, State } from "./conversation.ts";
import { RELAYED_FOR_MS } from "./conversation.ts";

export type Relay = {
  channel: Channel;
  // Is the second open for the project, and free (at its prompt, input empty)? Both are asked before the claim and again after it.
  free(): boolean;
  // Writes the text and Enter into the second; false when nothing was written.
  write(text: string): boolean;
  state: { get(): State; set(state: State): void };
  now?: () => number;
};

// One reading and, if a message waits, at most one taken. Rends the ID of the message handed to the second.
export async function relayOfWaiting(relay: Relay, refused: Set<string>): Promise<string | undefined> {
  const now = relay.now ?? Date.now;
  const state = relay.state.get();
  if (state.pending !== undefined || (state.relayed !== undefined && now() - state.relayed.at < RELAYED_FOR_MS)) return undefined;
  if (!relay.free()) return undefined;
  await relay.channel.read();
  const entry = relay.channel.waiting().find((one) => one.message.where !== "computer" && !refused.has(one.message.id));
  if (entry === undefined) return undefined;
  const id = entry.message.id;
  if (!(await relay.channel.claim(id))) {
    refused.add(id);
    return undefined;
  }
  const files = entry.message.files.length === 0 ? "" : `\n\n(files attached on the phone: ${entry.message.files.map((file) => file.name).join(", ")})`;
  const text = `${entry.message.text}${files}`.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
  relay.state.set({ ...relay.state.get(), relayed: { message: id, text, at: now() } });
  if (relay.free() && relay.write(text)) return id;
  // The claim is held and the second cannot take it: say so, the chef may write again (or ask on the phone).
  const { relayed: _, ...rest } = relay.state.get();
  relay.state.set(rest);
  await relay.channel.fail(id, "the computer's second was busy when it took this message").catch(() => {});
  return undefined;
}

export const RELAY_EVERY_MS = 15_000;

// While the app runs: every `RELAY_EVERY_MS`, each project whose second is open takes at most one waiting message. The channel's own
// reading rule (a minute, fifteen seconds while awaited, nothing in a quota pause) bounds what GitHub is asked.
export function watchTheSeconds(options: {
  opened(): Array<{ nom: string; dossier: string; cible: { nom: string; depot?: string } }>;
  channelOf(second: { nom: string; dossier: string; cible: { nom: string; depot?: string } }): Promise<Channel | undefined>;
  free(project: string): boolean;
  write(project: string, text: string): boolean;
  state: { get(project: string): State; set(project: string, state: State): void };
}): () => void {
  const channels = new Map<string, Promise<Channel | undefined>>();
  const refused = new Map<string, Set<string>>();
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (const second of options.opened()) {
        if (!channels.has(second.nom)) channels.set(second.nom, options.channelOf(second));
        const channel = await channels.get(second.nom);
        if (channel === undefined) {
          channels.delete(second.nom);
          continue;
        }
        if (!refused.has(second.nom)) refused.set(second.nom, new Set());
        const project = second.nom;
        await relayOfWaiting({ channel, free: () => options.free(project), write: (text) => options.write(project, text), state: { get: () => options.state.get(project), set: (state) => options.state.set(project, state) } }, refused.get(project)!).catch(() => {});
      }
    } finally {
      busy = false;
    }
  }, RELAY_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
