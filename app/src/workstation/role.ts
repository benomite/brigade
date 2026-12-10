// Ce qu'est l'app sur la machine où elle tourne : une station sur un ordinateur (Mac, Windows, Linux de bureau), qui lance la
// cuisine comme un serveur (`PRINCIPAL`) et où un projet peut cuire ; un poste sur un téléphone, qui pilote sans cuire.
//
// C'est le seul endroit de ce dossier où la plateforme compte ; le reste de la machine est dans ../platform.ts.
import { existsSync } from "node:fs";
import { join } from "node:path";

export type Role = { role: "station"; principal: string } | { role: "poste"; pourquoi: string };

// Les plateformes d'un téléphone, telles que Node les nomme.
export const PHONES: readonly string[] = ["android", "ios"];

// Le point d'entrée de la station, dans le dossier du runtime : la cuisine.
export const PRINCIPAL = join("src", "kitchen", "main.ts");

export type OptionsRole = {
  plateforme: string;
  // Le dossier du runtime, à côté de celui de l'app dans son clone.
  runtime: string;
  env: Record<string, string | undefined>;
  existe?: (path: string) => boolean;
};

export function roleOf(options: OptionsRole): Role {
  const exists = options.existe ?? existsSync;
  if (PHONES.includes(options.plateforme)) return { role: "poste", pourquoi: "a phone pilots, it does not cook" };
  // Pour essayer l'app sans que la machine devienne une station — ni gist sur GitHub, ni cook.
  if (options.env.BRIGADE_APP_STATION === "0") return { role: "poste", pourquoi: "BRIGADE_APP_STATION=0" };
  const principal = join(options.runtime, PRINCIPAL);
  if (!exists(principal)) return { role: "poste", pourquoi: `no station runtime beside the app (${principal})` };
  return { role: "station", principal };
}
