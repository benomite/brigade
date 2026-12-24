// Les commandes Bash qu'un cook du bac à sable peut lancer pour vérifier son
// travail : les tests et les linters de son projet. Pur : juge un texte.
//
// Une règle `Bash(motif)` ne convient pas ici. Établi en lançant `claude` en
// `dontAsk` : le `*` d'un motif couvre n'importe quoi, espaces comprises, donc
// `Bash(VAR=* ./bin/*)` autorise `VAR=a curl x ./bin/y`, et `./bin/*` autorise
// `./bin/../../usr/bin/curl`.
// La commande se juge donc ici, mot à mot, par un crochet PreToolUse
// (`crochet-bash.ts`) : il autorise ce que cette fonction accepte, et ne dit
// rien du reste, que `dontAsk` traite comme avant.
//
// Accepté : une suite de commandes séparées par `;`, dont chacune est
//   - une lecture simple (`ls`, `pwd`, `cat`, `head`, `tail`, `wc`), ou
//   - une commande que le projet déclare pour ses gates et son outil de preuve
//     (`declaration.ts`, clé `verification`) : ses mots en tête, des arguments
//     après, précédée ou non d'affectations `NOM=valeur` ; rien d'autre, aucun
//     nom d'outil ne se trouve ici ;
//   - `mkdir [-p] <dossier>` : un dossier du worktree, où le cook range ses
//     images (le bac à sable n'écrit que là).
// Refusé : tout ce qui compose autrement (`&`, `|`, `$`, `` ` ``, redirections,
// guillemets, sous-shell), un chemin qui sort du worktree (un `..` dans un mot,
// un mot absolu ou en `~`, nu ou collé à une option (`=`, `:`, `-c`) : sans quoi `cat /etc/passwd`
// passerait outre le périmètre que `dontAsk` donne à ses lectures), une variable qui change ce que
// le shell charge (`PATH`, `LD_PRELOAD`…).

const LECTURES = ["ls", "pwd", "cat", "head", "tail", "wc"];
const MKDIR = /^mkdir( -p)?( [^-\s]\S*)+ $/;
const INTERDIT = /[&|$`()<>{}\\"'\n\r\t]/;
const AFFECTATION = /^([A-Za-z_][A-Za-z0-9_]*)=(\S*)$/;
const VARIABLE_DANGEREUSE = /^(PATH|HOME|SHELL|IFS|ENV|BASH_ENV|(DY)?LD_\w*)=/i;
// Un chemin absolu ou en `~` au début du mot, ou collé à ce qui le précède :
// `=` (`--config=/x`), `,` ou `@`, ou `:` après une option (`--config:/x` ; pas
// celui d'une URL), ou une option courte
// (`-c/x`, `-o~/x`).
const HORS_DU_WORKTREE = /(^|[=,@]|^--?[\w-]+:|^-[A-Za-z0-9]+)[\/~]/;

const mots = (texte: string) => texte.split(/\s+/).filter(Boolean);
const horsDuWorktree = (m: string[]) => m.some((x) => x.split("/").includes("..") || HORS_DU_WORKTREE.test(x));

export function estUneVerification(commande: string, declarees: string[] = []) {
  const tout = mots(commande.replace(/;/g, " "));
  if (INTERDIT.test(commande) || horsDuWorktree(tout) || tout.some((x) => VARIABLE_DANGEREUSE.test(x))) return false;
  const maillons = commande.split(";").filter((x) => x.trim() !== "");
  return maillons.length > 0 && maillons.every((maillon) => {
    const m = mots(maillon), reste = `${m.slice(m.findIndex((x) => !AFFECTATION.test(x))).join(" ")} `;
    return LECTURES.includes(m[0] ?? "") || MKDIR.test(reste) || declarees.some((d) => reste.startsWith(`${mots(d).join(" ")} `));
  });
}

// Une commande qui vise visiblement les vérifications du projet (le programme
// d'une commande qu'il déclare, `mkdir`, une affectation en tête) sans que
// `estUneVerification` l'accepte : `dontAsk` va la refuser, et le crochet y
// joint ce que le cook doit lancer à la place.
export const viseUneVerification = (c: string, d: string[]) =>
  /(^|;)\s*[A-Za-z_]\w*=/.test(c) || mots(c.replace(/[;&|]/g, " ")).some((x) => x === "mkdir" || d.some((e) => mots(e)[0] === x));
