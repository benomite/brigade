// Le relais d'un cook : le process qui le porte, à la place du runtime, pour
// qu'il survive au runtime. Le runtime le lance détaché (chef de son propre
// groupe), lui remet sur son entrée ce qu'il faut lancer, puis ne fait plus que
// lire le flux brut, que le relais écrit masqué, et la fin, qu'il écrit quand le
// cook est mort. Un runtime qui s'en va laisse donc son cook tourner ; le
// suivant le retrouve dans ces fichiers (`superviseur.ts`, `suivreLeRelais`).
//
// Le relais ne juge rien et n'écrit aucun journal. Il sait trois choses :
// écrire ce que le cook dit, masqué ligne à ligne ; arrêter le cook quand on le
// lui demande (SIGTERM au relais : SIGTERM au groupe du cook, puis SIGKILL passé
// la grâce) ; et, le cook mort, tuer ce qui reste de son groupe et retirer sa
// racine temporaire avant d'écrire sa fin. Seul à signaler ce groupe : il sait
// quand il a cessé d'être le sien.
//
// Sous Windows, un SIGTERM tue sans gestionnaire : le relais ne l'entendrait
// pas. Le runtime y tue lui-même l'arbre du cook, dont le relais a écrit le pid
// (`superviseur.ts`, `demanderLArret`) ; le relais voit son cook mourir, tue ce
// qui reste de son arbre et écrit sa fin, comme ailleurs.
//
// `node relais.ts <run>` : le nom du run est sur la ligne de commande, pour
// qu'un runtime qui le retrouve sache que ce pid est bien ce relais-là.
import { spawn, type ChildProcess } from "./shared/sans-invite.ts";
import { signalerLArbre } from "./arbre.ts";
import { createWriteStream, realpathSync, renameSync, rmSync, writeFileSync, type WriteStream } from "node:fs";
import { basename, dirname } from "node:path";
import { attempt } from "./read-json.ts";
import type { Readable } from "node:stream";
import { ENGINES } from "./engine/index.ts";
import { masquerIdentifiants } from "./identifiants.ts";
import { lignesMasquees } from "./lignes-masquees.ts";
import { masqueDesSecrets } from "./masque.ts";

// Ce que le runtime remet au relais, sur son entrée, en une ligne JSON. Les
// secrets n'y passent que par là : ni sur la ligne de commande, ni sur disque.
export type ConsigneDuRelais = {
  commande: string;
  args: string[];
  // Ce que le cook lit sur son entrée (sa consigne), s'il en a une.
  entree?: string;
  cwd?: string;
  env: NodeJS.ProcessEnv;
  // Le flux brut ; la sortie d'erreur va dans `<flux>.stderr`.
  flux: string;
  // Où le relais écrit le pid du cook, puis sa fin.
  pid: string;
  fin: string;
  // Les valeurs à masquer dans ce que dit le cook, par nom.
  secrets: Record<string, string>;
  graceMs: number;
  attenteMax?: number;
  // La racine temporaire de l'agent (son TMPDIR, `agent-temp.ts`) : retirée à sa mort, seulement dans `brigade-cc`, jamais à travers un lien (#6145).
  temporaire?: string;
};

// Ce que le relais écrit quand le cook est mort.
export type FinDuRelais = { code: number | null; signal: string | null; erreur: string | null; masques: number };

// Écrit d'un seul geste : un lecteur ne voit jamais un fichier à moitié écrit.
export function ecrireAtomique(fichier: string, contenu: string): void {
  const provisoire = `${fichier}.${process.pid}.tmp`;
  writeFileSync(provisoire, contenu);
  renameSync(provisoire, fichier);
}

function relayer(consigne: ConsigneDuRelais): void {
  // Le jeton remis à ce `claude` : masqué par sa valeur, comme chez le runtime.
  for (const one of ENGINES) one.retainCredential(consigne.env);
  const masqueSecrets = Object.keys(consigne.secrets).length === 0 ? null : masqueDesSecrets(consigne.secrets);
  let masques = 0;
  const masquer = (texte: string) => {
    const lu = masquerIdentifiants(masqueSecrets?.(texte) ?? texte);
    masques += lu.masques;
    return lu.texte;
  };

  let enfant: ChildProcess | null = null;
  let mort = false;
  let grace: NodeJS.Timeout | undefined;
  // L'arbre du cook (`arbre.ts`), jamais après sa mort. Sous Windows, il se lit à partir de cet instant.
  let lancement = Date.now();
  const signaler = (signal: NodeJS.Signals): Promise<void> => (mort || enfant?.pid === undefined ? Promise.resolve() : signalerLArbre(enfant.pid, signal, { depuis: lancement }));
  let arretDemande = false;
  const arreter = () => {
    if (arretDemande) return;
    arretDemande = true;
    void signaler("SIGTERM");
    grace = setTimeout(() => void signaler("SIGKILL"), consigne.graceMs);
  };
  // Le relais n'entend que la demande d'arrêt, qu'il transmet : la fin d'un terminal ou un Ctrl-C ne le concerne pas.
  process.on("SIGTERM", arreter);
  process.on("SIGINT", () => {});
  process.on("SIGHUP", () => {});

  const finir = (fin: Omit<FinDuRelais, "masques">) => {
    const { temporaire = "" } = consigne;
    if (basename(dirname(temporaire)) === "brigade-cc" && attempt(() => realpathSync(dirname(temporaire)), null) === dirname(temporaire)) attempt(() => rmSync(temporaire, { recursive: true, force: true }), undefined);
    try {
      ecrireAtomique(consigne.fin, JSON.stringify({ ...fin, masques }));
    } catch {} // Le répertoire d'état a disparu : personne ne lira plus cette fin.
    process.exit(0);
  };

  try {
    lancement = Date.now();
    enfant = spawn(consigne.commande, consigne.args, {
      cwd: consigne.cwd,
      env: consigne.env,
      // Son propre groupe : un signal au groupe atteint ce qu'il a lancé, jamais le relais.
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    enfant.stdin?.on("error", () => {});
    enfant.stdin?.end(consigne.entree);
  } catch (erreur) {
    finir({ code: null, signal: null, erreur: erreur instanceof Error ? erreur.message : String(erreur) });
    return;
  }
  const lance = enfant;
  if (lance.pid !== undefined) {
    try {
      ecrireAtomique(consigne.pid, String(lance.pid));
    } catch {} // Sans ce fichier, seul ce relais peut arrêter le cook : cas ordinaire.
  }

  const fichiers = [createWriteStream(consigne.flux, { flags: "a" }), createWriteStream(`${consigne.flux}.stderr`, { flags: "a" })] as const;
  const garder = (tube: Readable, fichier: WriteStream) => {
    fichier.on("error", () => {});
    const lignes = lignesMasquees(masquer, (texte) => void (fichier.writable && fichier.write(texte)), consigne.attenteMax);
    let fini = false;
    const clore = () => {
      if (!fini) (fini = true, lignes.vider(), fichier.end());
    };
    tube.on("data", (morceau: Buffer) => lignes.recevoir(morceau));
    tube.on("end", clore);
    return clore;
  };
  const clore = [garder(lance.stdout as Readable, fichiers[0]), garder(lance.stderr as Readable, fichiers[1])];

  const conclure = (code: number | null, signal: string | null, erreur: string | null) => {
    if (mort) return;
    // Rien ne survit à son cook : ce qui reste de son arbre est tué maintenant,
    // puis plus aucun signal ne part. La fin ne s'écrit qu'après.
    const nettoye = signaler("SIGKILL");
    mort = true;
    clearTimeout(grace);
    let attendus = fichiers.length + 1;
    let filet: NodeJS.Timeout | undefined;
    const unDeMoins = () => {
      if (--attendus > 0) return;
      clearTimeout(filet);
      finir({ code, signal, erreur });
    };
    // Un process échappé du groupe peut garder les tubes ouverts : pas attendu au-delà de la grâce.
    filet = setTimeout(() => {
      lance.stdout?.destroy();
      lance.stderr?.destroy();
      for (const fichier of clore) fichier();
    }, consigne.graceMs);
    void nettoye.then(unDeMoins);
    for (const fichier of fichiers) {
      if (fichier.closed) unDeMoins();
      else fichier.once("close", unDeMoins);
    }
  };
  lance.once("error", (erreur) => conclure(null, null, erreur.message));
  lance.once("exit", (code, signal) => conclure(code, signal, null));
}

// Lancé comme un programme : la consigne arrive sur l'entrée, d'une traite.
if (import.meta.main) {
  const morceaux: Buffer[] = [];
  process.stdin.on("data", (morceau: Buffer) => morceaux.push(morceau));
  process.stdin.on("end", () => relayer(JSON.parse(Buffer.concat(morceaux).toString("utf8")) as ConsigneDuRelais));
}
