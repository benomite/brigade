// Les onglets de contenu d'un espace, en haut : l'app lit GitHub.

// Ce que l'écran principal montre en haut : un onglet, Paramètres — une seule page, sans sous-pages
// : ce que le chef règle, en trois groupes. Les
// pages Rail, Manager et General n'existent plus, ni leur lecture, ni l'onglet Cooks. Log n'a ni onglet ni bouton. Le coût n'est plus
// lu.
// `defaut` : la lecture que l'onglet ouvre — sans commande pour Paramètres.
export type Heading = { id: string; titre: string; defaut: string; lectures: readonly string[] };
export const PARAMETERS = "parametres";
export const HEADINGS: readonly Heading[] = [
  { id: PARAMETERS, titre: "Settings", defaut: PARAMETERS, lectures: [PARAMETERS] },
];
