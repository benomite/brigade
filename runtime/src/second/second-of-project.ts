// The second of one project on this station: its turn, its role and hooks (the same source as the computer's, shared/second/), its
// channel over the station's own `gh`, and the project's tickets read through the code host (docs/runtime/the-station-second.md).
import { fileURLToPath } from "node:url";
import { gestures } from "../code-host/index.ts";
import { GITHUB, stationChannel, turnOfSecond } from "../shared/index.ts";
import { stationId } from "../lock/index.ts";
import type { KitchenOptions } from "../kitchen/index.ts";
import { depositView } from "./station-view.ts";
import { stationSecond, viewsOf } from "./station-second.ts";

export function secondOfProject(options: Pick<KitchenOptions, "repo" | "ticketsRepo" | "base" | "clone" | "state" | "git" | "gh" | "log" | "launch" | "finished"> & Required<Pick<KitchenOptions, "quotaWait" | "settings">> & { name: string; root: string; ghBin: string }) {
  const { state, repo } = options;
  let channel: Awaited<ReturnType<typeof stationChannel>> | undefined;
  const second = stationSecond({
    ...options,
    turn: turnOfSecond({ node: process.execPath, cible: { nom: options.name, depot: repo }, views: viewsOf(state), scripts: { file: fileURLToPath(new URL("./station-file.ts", import.meta.url)), parking: fileURLToPath(new URL("./station-parking.ts", import.meta.url)) } }),
    deposit: (views) => depositView(gestures(options.gh, repo, () => options.settings()?.providers ?? GITHUB, undefined, undefined, options.ticketsRepo), options.name, views),
    channel: async () => (channel ??= await stationChannel({ gh: options.ghBin, env: process.env, repository: repo, station: stationId(options.root), quotaPause: () => options.quotaWait() !== null })),
  });
  return { turn: () => second.turn().catch((error: Error) => options.log(`second: turn failed — ${error.message}`)) };
}
