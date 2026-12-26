import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Gh } from "../code-host/index.ts";
import { readText } from "../shared/index.ts";
import { fileKitchenDefect } from "../ticket-store/index.ts";
import { sayOutcome, readUpdateState } from "../mise-a-jour/index.ts";

export function failedReturnTeller(options: { dir: string | undefined; root: string; gh: Gh; station: string; say: (line: string) => void }) {
  const told = join(options.root, "kitchen", "update-told");
  return async (): Promise<void> => {
    const last = options.dir === undefined ? undefined : readUpdateState(options.dir)?.derniere;
    if (last?.quoi !== "revenue" || last.retour === null || readText(told) === last.le) return;
    const body = `The station's update reads:\n\n> ${sayOutcome(last)}\n\nUntil the station serves again what it served, its update tries no new version that would restart it.`;
    try {
      options.say(`station: ${await fileKitchenDefect(options.gh, { title: `Station ${options.station}: its update failed, and so did its return to ${last.restauree}`, body }, "")}`);
      writeFileSync(told, last.le);
    } catch (error) { options.say(`station: its failed update is not told on GitHub — ${(error as Error).message}`); }
  };
}
