import { spawn, type ChildProcess, attempt, writeWhole } from "../shared/index.ts";
import { signalTree, maskCredentials, maskedLines, secretsMask } from "./index.ts";
import { createWriteStream, realpathSync, rmSync, type WriteStream } from "node:fs";
import { basename, dirname } from "node:path";
import type { Readable } from "node:stream";
import { ENGINES } from "../engine/index.ts";

export type ConsigneDuRelais = {
  commande: string;
  args: string[];
  entree?: string;
  cwd?: string;
  env: NodeJS.ProcessEnv;
  flux: string;
  pid: string;
  fin: string;
  secrets: Record<string, string>;
  graceMs: number;
  temporaire?: string;
};

export type FinDuRelais = { code: number | null; signal: string | null; erreur: string | null; masques: number };

function relayer(consigne: ConsigneDuRelais): void {
  for (const one of ENGINES) one.retainCredential(consigne.env);
  const masqueSecrets = Object.keys(consigne.secrets).length === 0 ? null : secretsMask(consigne.secrets);
  let masques = 0;
  const masquer = (texte: string) => {
    const lu = maskCredentials(masqueSecrets?.(texte) ?? texte);
    masques += lu.masques;
    return lu.texte;
  };

  let enfant: ChildProcess | null = null;
  let mort = false;
  let grace: NodeJS.Timeout | undefined;
  let lancement = Date.now();
  const signaler = (signal: NodeJS.Signals): Promise<void> => (mort || enfant?.pid === undefined ? Promise.resolve() : signalTree(enfant.pid, signal, { depuis: lancement }));
  let arretDemande = false;
  const arreter = () => {
    if (arretDemande) return;
    arretDemande = true;
    void signaler("SIGTERM");
    grace = setTimeout(() => void signaler("SIGKILL"), consigne.graceMs);
  };
  process.on("SIGTERM", arreter);
  process.on("SIGINT", () => {});
  process.on("SIGHUP", () => {});

  const finir = (fin: Omit<FinDuRelais, "masques">) => {
    const { temporaire = "" } = consigne;
    if (basename(dirname(temporaire)) === "brigade-cc" && attempt(() => realpathSync(dirname(temporaire)), null) === dirname(temporaire)) attempt(() => rmSync(temporaire, { recursive: true, force: true }), undefined);
    try {
      writeWhole(consigne.fin, JSON.stringify({ ...fin, masques }));
    } catch {}
    process.exit(0);
  };

  try {
    lancement = Date.now();
    enfant = spawn(consigne.commande, consigne.args, {
      cwd: consigne.cwd,
      env: consigne.env,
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
      writeWhole(consigne.pid, String(lance.pid));
    } catch {}
  }

  const fichiers = [createWriteStream(consigne.flux, { flags: "a" }), createWriteStream(`${consigne.flux}.stderr`, { flags: "a" })] as const;
  const garder = (tube: Readable, fichier: WriteStream) => {
    fichier.on("error", () => {});
    const lignes = maskedLines(masquer, (texte) => void (fichier.writable && fichier.write(texte)));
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

if (import.meta.main) {
  const morceaux: Buffer[] = [];
  process.stdin.on("data", (morceau: Buffer) => morceaux.push(morceau));
  process.stdin.on("end", () => relayer(JSON.parse(Buffer.concat(morceaux).toString("utf8")) as ConsigneDuRelais));
}
