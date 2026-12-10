// Où tourne la cuisine d'un projet : sur cet ordinateur, ou nulle part. C'est la cuisine de cet ordinateur qui le dit, pas
// `app.json` : un projet qu'elle cuit a sa ligne dans `<BRIGADE_STATION_DIR>/kitchen/projects`, relue à chaque lecture. Les
// autres projets se lisent du tableau de leur cuisine sur GitHub. Une app qui n'est pas une station (téléphone,
// `BRIGADE_APP_STATION=0`) ne lit rien ici.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Kitchen, Locale } from "../box.ts";

// Les projets que cuit la cuisine d'une station, dans son ordre : le premier champ de chaque ligne qui
// en a au moins deux (nom, dépôt), comme runtime/src/shared/projects.ts. Les blancs et les commentaires
// ne servent rien. Un fichier absent ou illisible : aucun.
export function servedBy(root: string): string[] {
  let text: string;
  try {
    text = readFileSync(join(root, "kitchen", "projects"), "utf8");
  } catch {
    return [];
  }
  const names: string[] = [];
  for (const line of text.split("\n")) {
    const fields = line.trim().split(/\s+/).filter(Boolean);
    const [name] = fields;
    if (name === undefined || name.startsWith("#") || fields.length < 2 || names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

export type KitchensHere = {
  cuisineDe(project: { nom: string }): Kitchen | undefined;
  ici(name: string): boolean;
};

export function holdKitchensHere(options: {
  locale: Locale | undefined;
  surChangement?: (servedOnes: readonly string[]) => void;
}): KitchensHere {
  const { locale } = options;
  let knownOnes: readonly string[] = locale === undefined ? [] : servedBy(locale.racine);
  const reread = (): readonly string[] => {
    if (locale === undefined) return knownOnes;
    const readOnes = servedBy(locale.racine);
    if (readOnes.join("\n") !== knownOnes.join("\n")) {
      knownOnes = readOnes;
      // Après la lecture en cours : celui qui a demandé n'est pas interrompu par ce qui suit.
      if (options.surChangement !== undefined) queueMicrotask(() => options.surChangement?.(readOnes));
    }
    return knownOnes;
  };
  return {
    cuisineDe({ nom: name }) {
      return locale !== undefined && reread().includes(name) ? { locale } : undefined;
    },
    ici: (name) => locale !== undefined && reread().includes(name),
  };
}
