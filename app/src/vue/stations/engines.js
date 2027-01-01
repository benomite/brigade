// @ts-check

/** @typedef {{ id: string, name: string, lacks?: string }} EngineShown */

const NAMES = { "claude-subscription": "Claude subscription", "claude-api-key": "Claude API key", codex: "Codex", endpoint: "Model endpoint" };
export const WORDS = { moteur: "engine", secours: "fallback", attente: "quota used up", aucun: "none", refus: "nothing cooks here" };

/**
 * @param {readonly EngineShown[]} engines
 * @param {string} key
 */
export const nameOf = (engines, key) => engines.find((engine) => engine.id === key)?.name ?? key;
/** @param {string} key */
export const nameOfRun = (key) => NAMES[/** @type {keyof typeof NAMES} */ (key)] ?? key;
