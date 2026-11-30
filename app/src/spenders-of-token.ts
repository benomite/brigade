// Qui a dépensé le jeton du chef cette heure (#4620) : ce que GitHub dit dépensé (`x-ratelimit`) et ce que l'app a compté
// elle-même, sur la même heure de GitHub — le compte de l'app repart quand le sien repart (`x-ratelimit-reset`, #4979). Le reste
// est le runtime d'une station et le `gh` des agents, que l'app ne distingue pas. Deux heures différentes, ou une part de l'app
// plus grande que le total, et le rapport dit qu'il ne sait pas : jamais une part impossible.
// Pur : aucun import, aucun appel.

// Un compte, et l'heure de GitHub qu'il couvre, nommée par l'instant où elle repart (`x-ratelimit-reset`, en ms).
export type CountOfHour = { count: number; repriseLe: number };
// `app` : nul quand le rapport ne peut pas dire sa part.
export type SpendersOfToken = { spent: number; app: number | null; sentence: string };

export function spendersOfToken({ github, app }: { github: CountOfHour; app: CountOfHour }): SpendersOfToken {
  const spent = github.count;
  if (app.repriseLe !== github.repriseLe) return { spent, app: null, sentence: `Who spent the token this hour cannot be told: the app's count and GitHub's (${spent} requests) cover different hours.` };
  if (app.count > spent) return { spent, app: null, sentence: `Who spent the token this hour cannot be told: the app's count does not fit in the ${spent} requests GitHub counts.` };
  return { spent, app: app.count, sentence: `Who spent the token this hour, of ${spent} requests GitHub counts: the app ${app.count}, the Mac station's runtime and the agents' \`gh\` ${spent - app.count}.` };
}
