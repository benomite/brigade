// @ts-check
// Le menu de la page d'un projet : Rail · Stations · Agents · Know-how · Settings. Rail, Stations, Agents et Know-how
// sont les onglets que le projet retient ; Settings s'ouvre par-dessus, comme une page. Ce module ne touche pas
// `document` : la vue pose les boutons.

export const RAIL = "rail";
export const STATIONS = "stations";
export const AGENTS = "agents";
export const KNOW_HOW = "know-how";

// Les entrées du menu qui sont des onglets, dans l'ordre ; Settings vient après, de la vue.
export const MENU = [
  { id: RAIL, titre: "Rail" },
  { id: STATIONS, titre: "Stations" },
  { id: AGENTS, titre: "Agents" },
  { id: KNOW_HOW, titre: "Know-how" },
];
