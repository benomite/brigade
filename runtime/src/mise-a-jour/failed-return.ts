// A station whose update failed, and whose return to the version before failed the same check, says so where the chef
// reads: a kitchen defect on Brigade's repository, once per failure (its time is kept in `<station>/kitchen/update-told`).
// Until the station serves again what it served, its update tries no new version (mettre-a-jour.ts, #6149).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Gh } from "../code-host/github/gh.ts";
import { readText } from "../read-json.ts";
import { fileKitchenDefect } from "../ticket-store/github/kitchen-defect.ts";
import { direIssue } from "./dire.ts";
import { lireEtatMiseAJour } from "./etat.ts";

// `dir`: the update's directory (`BRIGADE_MISE_A_JOUR_DIR`), only on a box; elsewhere nothing is told.
export function failedReturnTeller(options: { dir: string | undefined; root: string; gh: Gh; station: string; say: (line: string) => void }) {
  const told = join(options.root, "kitchen", "update-told");
  return async (): Promise<void> => {
    const last = options.dir === undefined ? undefined : lireEtatMiseAJour(options.dir)?.derniere;
    if (last?.quoi !== "revenue" || last.retour === null || readText(told) === last.le) return;
    const body = `The station's update reads:\n\n> ${direIssue(last)}\n\nUntil the station serves again what it served, its update tries no new version that would restart it.`;
    try {
      options.say(`station: ${await fileKitchenDefect(options.gh, { title: `Station ${options.station}: its update failed, and so did its return to ${last.restauree}`, body }, "")}`);
      writeFileSync(told, last.le);
    } catch (error) { options.say(`station: its failed update is not told on GitHub — ${(error as Error).message}`); }
  };
}
