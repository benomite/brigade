// @ts-check
// Les moteurs d'une station : ce sur quoi ses cooks tournent. Seul ce qui tourne vraiment se montre — l'abonnement Claude ;
// une clé d'API de Claude, Codex et un moteur de secours sont retirés tant que les cooks les ignorent (#5760 ; Codex revient
// avec la phase 2, #5761). Le contrat est celui des réglages de la station (`engine`, `settings-of-the-station.ts`).

/** @typedef {"claude-subscription"} Engine */

export const ENGINES = /** @type {const} */ ([
  { cle: "claude-subscription", nom: "Claude subscription" },
]);
/** @type {Engine} */
export const BY_DEFAULT = "claude-subscription";

export const WORDS = {
  moteur: "engine",
};

/** @param {string} key */
export const nameOf = (key) => ENGINES.find((engine) => engine.cle === key)?.nom ?? key;
