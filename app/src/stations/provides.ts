// Ce que la station de cet ordinateur fournit, tel que l'installation le dit : l'app écrit cela dans son appairage
// (document.ts) et le reprend dans la demande de chaque projet où la station est ajoutée (projects/projects.ts), où la
// principale du projet le lit.
//
// Un Mac fournit toujours `macos`, plus chaque capacité que le runtime détecte sans rien lancer (`capacitesDeLaMachine` :
// Chrome, SDK Android…). Une autre machine ne fournit que ce qu'on y détecte (platform.ts).
import { isOneMac } from "../platform.ts";
import { capacitiesRead } from "../projects/request.ts";
import type { CapacityOfTheMachine } from "../projects/projects.ts";

// La capacité que demande un ticket qui doit cuire sur un Mac.
export const MACOS = "macos";

export function whatProvidesThisComputer(platform: string, detected: readonly CapacityOfTheMachine[]): string[] {
  return capacitiesRead([...(isOneMac(platform) ? [MACOS] : []), ...detected.filter(({ detectee }) => detectee).map(({ capacite: capacity }) => capacity)]);
}
