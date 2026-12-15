// @ts-check
// Les moteurs d'une station : ce sur quoi ses cooks tournent. La liste n'est pas écrite ici : elle vient des réglages de la
// station (`engines`, le `ENGINES` du runtime), pour que seul ce qui tourne vraiment se montre.

/** @typedef {{ id: string, name: string }} EngineShown */
/** @typedef {{ id: string, fallback: boolean, until: number | null }} Cooking */

export const WORDS = {
  moteur: "engine",
  secours: "fallback",
  attente: "quota used up",
  aucun: "none",
};

/** @param {readonly EngineShown[]} engines @param {string} key */
export const nameOf = (engines, key) => engines.find((engine) => engine.id === key)?.name ?? key;
