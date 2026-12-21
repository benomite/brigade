// A station whose update failed, and whose return to the version before failed the same check, says so where the chef
// reads: a kitchen defect on Brigade's repository, once per failure (its time is kept in `<station>/kitchen/update-told`).
// Until the station serves again what it served, its update tries no new version (mettre-a-jour.ts, #6149).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Gh } from "../kitchen/github.ts";
import { readText } from "../read-json.ts";
import { fileKitchenDefect } from "../ticket-store/github/kitchen-defect.ts";
import { direIssue } from "./dire.ts";
import { ETAT, lireEtatMiseAJour } from "./etat.ts";

export function failedReturnTeller(options: { dir: string; root: string; gh: Gh; station: string; say: (line: string) => void; repo?: string }) {
  const told = join(options.root, "kitchen", "update-told");
  let failed = "";
  return async (): Promise<void> => {
    const last = lireEtatMiseAJour(options.dir)?.derniere;
    if (last?.quoi !== "revenue" || last.retour === null || readText(told) === last.le) return;
    const body = `The station's update reads:\n\n> ${direIssue(last)}\n\nUntil the station serves again what it served, its update tries no new version that would restart it (\`${join(options.dir, ETAT)}\`).`;
    try {
      options.say(`station: ${await fileKitchenDefect(options.gh, { title: `Station ${options.station}: its update failed, and so did its return to ${last.restauree}`, body }, "", options.repo)}`);
      writeFileSync(told, last.le);
    } catch (error) {
      if ((error as Error).message !== failed) options.say(`station: its failed update is not told on GitHub — ${(failed = (error as Error).message)}`);
    }
  };
}
