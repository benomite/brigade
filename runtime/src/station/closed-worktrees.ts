// Retire les entrées de worktrees dont le ticket est fermé et le dossier disparu (#4658, #4999). Le worktree d'un
// cook sorti part déjà à sa sortie (`restes-du-cook.ts`). Un ticket ouvert, illisible ou en cuisine garde son
// entrée, et un dossier qui existe garde la sienne : la cuisine ne retire jamais ce qui peut servir.
import { existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

// `<n>-github`, ou `<geste>-<n>-github` (`gates-`, `review-`, `reprise-`…). Les
// worktrees de PR externes (`…-pr-<n>-github`) ne sont pas ceux d'un ticket.
export function ticketOfWorktree(nom: string): number | null {
  if (/-pr-\d+-github$/.test(nom)) return null;
  const numero = /^(?:[a-z][a-z-]*-)?(\d+)-github$/.exec(nom)?.[1];
  return numero === undefined ? null : Number(numero);
}

export type GitRun = (cwd: string, args: string[]) => Promise<string>;

// Les entrées que git garde dont le dossier n'existe plus. Un dossier qui existe n'est jamais listé : son entrée n'est à personne d'autre que lui (#4999).
export async function goneEntries(git: GitRun, clone: string, exists: (path: string) => boolean = existsSync): Promise<string[]> {
  const listed = await git(clone, ["worktree", "list", "--porcelain"]);
  return listed.split("\n\n").flatMap((bloc) => {
    const chemin = /^worktree (.+)$/m.exec(bloc)?.[1];
    return chemin !== undefined && !exists(chemin) ? [chemin] : [];
  });
}

// Crée le worktree d'un ticket sur sa branche (#4999). Sa propre entrée, si son dossier a disparu (redémarrage, disque démonté),
// part d'abord : sans cela git refuse la branche « déjà extraite » dans un dossier absent. Si la branche est extraite dans un
// dossier qui existe ailleurs, le worktree naît détaché puis prend la branche sans la garde de git : le dossier voisin n'est pas touché.
export async function addTicketWorktree(git: GitRun, clone: string, wt: string, branch: string, start: string, exists: (path: string) => boolean = existsSync): Promise<void> {
  if ((await goneEntries(git, clone, exists)).some((chemin) => resolve(chemin) === resolve(wt))) await git(clone, ["worktree", "remove", "--force", wt]);
  try {
    await git(clone, ["worktree", "add", "--force", "-B", branch, wt, start]);
  } catch {
    await git(clone, ["worktree", "add", "--detach", wt, start]);
    await git(wt, ["checkout", "--quiet", "--ignore-other-worktrees", "-B", branch, start]).catch(async (erreur) => {
      await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
      throw erreur;
    });
  }
}

export type ClosedWorktrees = {
  dossier: string;
  // Les chemins des entrées dont le dossier n'existe plus (`goneEntries`).
  entries: () => Promise<string[]>;
  // Vrai si le ticket est lu fermé ; faux ou illisible : il compte pour ouvert.
  ferme: (ticket: number) => Promise<boolean>;
  enCuisine: (ticket: number) => boolean;
  // Retire l'entrée d'un worktree que git connaît.
  retirer: (chemin: string) => void | Promise<void>;
  avertir?: (message: string) => void;
};

// Les entrées retirées. Seule l'entrée d'un ticket fermé dont le dossier a disparu part : jamais celle d'un ticket ouvert,
// en cuisine ou illisible, jamais celle d'un dossier qui existe (#4999). Ne lève jamais : un échec est dit, le suivant est tenté.
export async function removeGoneEntriesOfClosedTickets({ dossier, entries, ferme, enCuisine, retirer, avertir = (m) => console.error(m) }: ClosedWorktrees): Promise<string[]> {
  let chemins: string[];
  try {
    chemins = await entries();
  } catch (erreur) {
    if (!existsSync(dossier)) return [];
    avertir(`brigade : the worktree entries could not be listed — ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    return [];
  }
  const retires: string[] = [];
  for (const chemin of chemins) {
    const nom = basename(chemin);
    const ticket = resolve(dirname(chemin)) === resolve(dossier) ? ticketOfWorktree(nom) : null;
    if (ticket === null || enCuisine(ticket)) continue;
    try {
      if (!(await ferme(ticket))) continue;
      await retirer(chemin);
      retires.push(chemin);
    } catch (erreur) {
      avertir(`brigade : worktree ${nom} of a closed ticket could not be removed — ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }
  return retires;
}
