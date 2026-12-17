// @ts-check
// Les moteurs d'une station : la liste vient de ses réglages (`engines`, le `ENGINES` du runtime), jamais écrite ici.

/** @typedef {{ id: string, name: string, lacks?: string }} EngineShown */

// How a run's record names the engines that can have cooked a delivery (the sheet), even those the settings do not offer.
const NAMES = { "claude-subscription": "Claude subscription", "claude-api-key": "Claude API key", codex: "Codex" };
export const WORDS = { moteur: "engine", secours: "fallback", attente: "quota used up", aucun: "none", refus: "nothing cooks here" };

/** @param {readonly EngineShown[]} engines @param {string} key */
export const nameOf = (engines, key) => engines.find((engine) => engine.id === key)?.name ?? key;
/** @param {string} key */
export const nameOfRun = (key) => NAMES[/** @type {keyof typeof NAMES} */ (key)] ?? key;
