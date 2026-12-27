import { mkdirSync, writeFileSync } from "node:fs";
import { LABELS, vueOf, type CardOfTheVue, type VueOfProject } from "../shared/index.ts";
import type { TicketStore } from "../ticket-store/index.ts";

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
