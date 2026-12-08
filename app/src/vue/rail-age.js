// @ts-check
// Les heures et l'âge du rail, en phrases : des fonctions pures, sans DOM.
// Le format des heures, comme src/format.ts : la vue est un module du navigateur, sans bundler,
// et ne peut pas importer du TypeScript — la locale est la même, anglaise.
export const hourOf = (/** @type {number | string | Date} */ instant) => new Date(instant).toLocaleTimeString("en-US");
export const hourShort = (/** @type {number | string} */ instant) => new Date(instant).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
// L'âge du rail montré, au survol de la ligne d'état et du bandeau, jamais une ligne de plus : l'heure où la box a lu
// l'état qu'elle a publié — pas celle où l'app a lu GitHub, qui est toujours récente. Périmé, le signe de fraîcheur le dit à part.
/** @param {string} publishedThe @param {string} readOne */
export function ageOfRail(publishedThe, readOne) {
  const minutes = Math.floor(Math.max(0, Date.parse(readOne) - Date.parse(publishedThe)) / 60_000);
  const age = minutes < 1 ? "less than a minute" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
  return `rail as GitHub said it ${age} ago, at ${hourShort(publishedThe)} — the box publishes its rail on GitHub, and the app reads it every 30 seconds: this is the age of what the box published, not of the app's reading`;
}
// Le haut du rail ne dit rien d'une lecture récente. Passé ce délai sans lecture neuve — la box est
// relue toutes les trente secondes —, une mention discrète dit depuis quand.
const READ_OLD_MS = 120_000;
/** @param {number | string} readOne @param {number} now */
export function staleSentence(readOne, now) {
  const age = now - new Date(readOne).getTime();
  if (!(age > READ_OLD_MS)) return undefined;
  return `up to date ${Math.floor(age / 60_000)} min ago — the station has not answered since`;
}
