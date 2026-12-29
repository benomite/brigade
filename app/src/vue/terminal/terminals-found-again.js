// @ts-check

/**
 * @param {{ terminauxOuverts?: () => Promise<import("../../terminals.ts").Open[]> }} brigade
 * @param {{ receive: (terminal: import("../../terminals.ts").Terminal) => void, write: (id: number, text: string) => void }} view
 */
export async function findAgainTheTerminals(brigade, { receive, write }) {
  /** @type {import("../../terminals.ts").Open[]} */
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
