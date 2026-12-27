import { gestures } from "../code-host/index.ts";
import { GITHUB, stationChannel, turnOfSecond } from "../shared/index.ts";
import { stationId } from "../lock/index.ts";
import type { KitchenOptions } from "../kitchen/index.ts";
import { applyActions, ticketingOf } from "./station-actions.ts";
import { queueOf } from "./station-file.ts";
import { depositView } from "./station-view.ts";
import { stationSecond, viewsOf } from "./station-second.ts";

export function secondOfProject(options: Pick<KitchenOptions, "repo" | "ticketsRepo" | "base" | "clone" | "state" | "git" | "gh" | "log" | "launch" | "finished"> & Required<Pick<KitchenOptions, "quotaWait" | "settings">> & { name: string; root: string; ghBin: string }) {
  const { state, repo } = options;
  const ticketsRepo = options.ticketsRepo ?? repo;
  const providers = () => options.settings()?.providers ?? GITHUB;
  const tickets = gestures(options.gh, repo, providers, undefined, undefined, ticketsRepo);
  let channel: Awaited<ReturnType<typeof stationChannel>> | undefined;
  const second = stationSecond({
    ...options,
    turn: turnOfSecond({ node: process.execPath, cible: { nom: options.name }, views: viewsOf(state) }),
    deposit: async (views) => {
      await depositView(tickets, options.name, views);
    },
    queue: () => queueOf(tickets),
    apply: (answer) => applyActions(answer, tickets, ticketingOf(tickets, providers().ticketStore, ticketsRepo)),
    channel: async () => (channel ??= await stationChannel({ gh: options.ghBin, env: process.env, repository: repo, station: stationId(options.root), quotaPause: () => options.quotaWait() !== null })),
  });
  return { turn: () => second.turn().catch((error: Error) => options.log(`second: turn failed — ${error.message}`)) };
}
