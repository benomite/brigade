import type { Channel, State } from "./conversation.ts";
import { RELAYED_FOR_MS } from "./conversation.ts";

export type Relay = {
  channel: Channel;
  free(): boolean;
  write(text: string): boolean;
  state: { get(): State; set(state: State): void };
  now?: () => number;
};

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
  const { relayed: _, ...rest } = relay.state.get();
  relay.state.set(rest);
  await relay.channel.fail(id, "the computer's second was busy when it took this message").catch(() => {});
  return undefined;
}

export const RELAY_EVERY_MS = 15_000;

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
