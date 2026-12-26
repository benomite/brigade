// The project's view for the station's second, for its "why are we blocked?" hook (blockage-of-second.ts): the app deposits the view of
// its board for the computer's second; the station has no board, so it puts the cards of the rail it reads from the ticket store — the open
// tickets the kitchen serves, by their labels — before each turn of the second. Each card says what it waits on.
import { mkdirSync, writeFileSync } from "node:fs";
import { LABELS } from "../shared/labels.ts";
import { vueOf } from "../shared/second/blockage-of-second.ts";
import type { CardOfTheVue, VueOfProject } from "../shared/second/context-of-blockage.ts";
import type { TicketStore } from "../ticket-store/store.ts";

type Issue = { number: number; title: string; labels: readonly string[] };
const STATES: Array<[string, string, string]> = [
  [LABELS.parkedChef, "waiting for the chef", "the chef"],
  [LABELS.parked, "parked", "whoever its last parking comment names"],
  [LABELS.inPass, "in pass", "the pass"],
  [LABELS.taken, "taken", "a cook"],
  [LABELS.ready, "on the rail", "a free place for a cook"],
];

export function viewOfIssues(issues: readonly Issue[]): VueOfProject {
  const rail: CardOfTheVue[] = [];
  for (const issue of [...issues].sort((a, b) => a.number - b.number)) {
    const state = STATES.find(([label]) => issue.labels.includes(label));
    if (state !== undefined) rail.push({ number: issue.number, title: issue.title.replace(/\s+/g, " ").trim(), displayed: state[1], real: state[1], waitsOn: state[2] });
  }
  return { banners: [], rail };
}

export async function depositView(store: Pick<TicketStore, "queue">, name: string, views: string): Promise<void> {
  mkdirSync(views, { recursive: true });
  writeFileSync(vueOf(views, name), JSON.stringify(viewOfIssues((await store.queue()).issues)));
}
