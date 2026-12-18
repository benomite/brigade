// Où les outils `capture` et `drive` écrivent : lancés par la cuisine (BRIGADE_WORKTREE posé), sous ce dossier, nulle part ailleurs.
// Un chemin absolu, un `..` qui en sort, ou un dossier lien vers l'extérieur est refusé. Lancés à la main, le chemin reste libre.
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";

export function sortieDans(chemin: string, racine = process.env.BRIGADE_WORKTREE): string {
  if (racine === undefined || racine === "") return chemin;
  const reelle = realpathSync(racine);
  const voulu = resolve(reelle, chemin);
  const dehors = (autre: string) => isAbsolute(relative(reelle, autre)) || relative(reelle, autre).split(/[\\/]/)[0] === "..";
  let parent = voulu;
  while (!existsSync(parent) && parent !== dirname(parent)) parent = dirname(parent);
  if (isAbsolute(chemin) || dehors(voulu) || dehors(realpathSync(parent))) throw new Error(`la sortie doit rester sous le worktree : ${chemin}`);
  return voulu;
}
