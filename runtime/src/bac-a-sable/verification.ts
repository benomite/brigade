const LECTURES = ["ls", "pwd", "cat", "head", "tail", "wc"];
const MKDIR = /^mkdir( -p)?( [^-\s]\S*)+ $/;
const INTERDIT = /[&|$`()<>{}\\"'\n\r\t]/;
const AFFECTATION = /^([A-Za-z_][A-Za-z0-9_]*)=(\S*)$/;
const VARIABLE_DANGEREUSE = /^(PATH|HOME|SHELL|IFS|ENV|BASH_ENV|(DY)?LD_\w*)=/i;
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

export const viseUneVerification = (c: string, d: string[]) =>
  /(^|;)\s*[A-Za-z_]\w*=/.test(c) || mots(c.replace(/[;&|]/g, " ")).some((x) => x === "mkdir" || d.some((e) => mots(e)[0] === x));
