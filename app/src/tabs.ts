// Les onglets de contenu d'un espace, en haut : l'app lit GitHub.

// Ce que l'écran principal montre en haut : un onglet, Paramètres — une seule page, ce que le chef règle en trois groupes. Pas d'onglet Cooks ni Log, le coût n'est plus lu.
// `defaut` : la lecture que l'onglet ouvre — sans commande pour Paramètres.
export type Heading = { id: string; titre: string; defaut: string; lectures: readonly string[] };
export const PARAMETERS = "parametres";
export const HEADINGS: readonly Heading[] = [
  { id: PARAMETERS, titre: "Settings", defaut: PARAMETERS, lectures: [PARAMETERS] },
];
