// @ts-check

// La fenêtre s'est rechargée : les terminaux ouverts avant sont restés au process principal ; chacun retrouve son onglet
// et ce qu'il avait écrit, rien n'est relancé. Une lecture qui échoue n'empêche pas la vue de s'ouvrir : chaque terminal revient alors
// à l'ouverture de son projet (`espace`), sans ce qu'il avait écrit.
/**
 * @param {{ terminauxOuverts?: () => Promise<import("../terminals.ts").Open[]> }} brigade
 * @param {{ receive: (terminal: import("../terminals.ts").Terminal) => void, write: (id: number, text: string) => void }} view
 */
export async function findAgainTheTerminals(brigade, { receive, write }) {
  /** @type {import("../terminals.ts").Open[]} */
  let openOnes = [];
  try {
    openOnes = (await brigade.terminauxOuverts?.()) ?? [];
  } catch {
    openOnes = [];
  }
  for (const { terminal, ecrit: written } of openOnes) {
    receive(terminal);
    if (written !== "") write(terminal.id, written);
  }
}
