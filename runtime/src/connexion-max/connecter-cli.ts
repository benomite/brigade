import { spawn } from "../shared/index.ts";
import { accessSync, chmodSync, constants, existsSync, lstatSync, mkdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { inProcess, Output, type Call, SYSTEMD_PATH, connectMax, ConnectionNotMade, TokenMask, type LaunchResult, type LaunchMode } from "./index.ts";
import { TOKEN_FILE_VARIABLE, creationFileOf } from "../engine/index.ts";

const COMPTE = "brigade";
const REUSSI = 0, ECHEC = 1, REFUS = 2;

export type Machine = {
  compte: string;
  jeton: string;
  creation: string;
  environnement: string;
  redemarrer: () => Promise<LaunchResult>;
  path: string;
  lien: string;
  installeur: string;
  home: (compte: string) => Promise<string | null>;
  root: () => boolean;
  utilisateur: () => string;
  afficher: (texte: string) => void;
  delaiMuet: number;
};

export const SERVEUR: Machine = {
  compte: COMPTE,
  jeton: "/etc/brigade/claude-token",
  creation: creationFileOf("/etc/brigade/claude-token"),
  environnement: "/etc/brigade/jeton.env",
  redemarrer: () => executer("systemctl", ["restart", "brigade-station.service"], { PATH: SYSTEMD_PATH }, false),
  path: SYSTEMD_PATH,
  lien: "/usr/local/bin/claude",
  installeur: "curl -fsSL https://claude.ai/install.sh | bash",
  home: async (compte) => {
    const { code, sortie } = await executer("getent", ["passwd", compte], {}, false);
    return code === 0 ? (sortie.trim().split(":")[5] ?? null) || null : null;
  },
  root: () => process.getuid?.() === 0,
  utilisateur: () => userInfo().username,
  afficher: (texte) => void process.stdout.write(texte),
  delaiMuet: 3 * 60_000,
};

type Montrer = { afficher: (texte: string) => void; delaiMuet: number };

function executer(commande: string, args: string[], env: Record<string, string>, mode: LaunchMode | boolean, montrer?: Montrer): Promise<LaunchResult> {
  return new Promise((resoudre) => {
    const heritee = mode === true || mode === "herite";
    const enfant = spawn(commande, args, { env, stdio: heritee ? "inherit" : mode === "affiche" ? ["inherit", "pipe", "pipe"] : ["ignore", "pipe", "pipe"] });
    let sortie = "", muet = false;
    const masque = mode === "affiche" && montrer ? new TokenMask() : null;
    const minuteur = masque && montrer ? setTimeout(() => ((muet = true), enfant.kill("SIGTERM")), montrer.delaiMuet) : null;
    const lire = (bloc: Buffer) => {
      if (minuteur) clearTimeout(minuteur);
      const texte = bloc.toString();
      sortie += texte;
      const visible = masque?.passer(texte);
      if (visible) montrer?.afficher(visible);
    };
    enfant.stdout?.on("data", lire);
    enfant.stderr?.on("data", lire);
    enfant.on("error", (erreur: NodeJS.ErrnoException) => {
      if (minuteur) clearTimeout(minuteur);
      resoudre({ code: erreur.code === "ENOENT" ? 127 : 126, sortie: `${sortie}${erreur.message}` });
    });
    enfant.on("close", (code) => {
      if (minuteur) clearTimeout(minuteur);
      const reste = masque?.fin();
      if (reste) montrer?.afficher(reste);
      resoudre(muet ? { code, sortie, muet } : { code, sortie });
    });
  });
}

function dansLePath(nom: string, path: string): string | null {
  for (const repertoire of path.split(delimiter)) {
    const chemin = join(repertoire, nom);
    try {
      accessSync(chemin, constants.X_OK);
      return chemin;
    } catch {}
  }
  return null;
}

export async function principal({ args, dire, redire }: Call, machine: Machine = SERVEUR): Promise<void> {
  const refuser = (motif: string): never => {
    redire(`brigade : connexion Max refusée — ${motif}`);
    throw new Output(REFUS);
  };
  if (args.length > 0) refuser(`argument inconnu « ${args[0]} » — l'étape n'en prend aucun`);
  const root = machine.root();
  if (!root && machine.utilisateur() !== machine.compte) refuser(`elle se fait en root (sudo), ou sous le compte ${machine.compte} : c'est lui qui porte la connexion Max de la station`);
  const home = (await machine.home(machine.compte)) ?? refuser(`le compte ${machine.compte} n'existe pas — la station est-elle installée ?`);

  const env = { HOME: home, PATH: machine.path, LANG: "C.UTF-8" };
  const lancer = (commande: string, arguments_: string[], mode: LaunchMode) =>
    root
      ? executer("runuser", ["-u", machine.compte, "--", "env", "-i", ...Object.entries(env).map(([nom, valeur]) => `${nom}=${valeur}`), commande, ...arguments_], { PATH: SYSTEMD_PATH }, mode, machine)
      : executer(commande, arguments_, env, mode, machine);

  const ranger = async (jeton: string, creation: string) => {
    try {
      mkdirSync(dirname(machine.jeton), { recursive: true, mode: 0o750 });
      const poser = (fichier: string, contenu: string, mode: number) => {
        writeFileSync(fichier, contenu, { mode });
        chmodSync(fichier, mode);
      };
      poser(machine.jeton, `${jeton}\n`, 0o600);
      poser(machine.creation, `${creation}\n`, 0o644);
      poser(machine.environnement, `${TOKEN_FILE_VARIABLE}=${machine.jeton}\n`, 0o644);
      if (root) {
        const chown = await executer("chown", [`${machine.compte}:`, dirname(machine.jeton), machine.jeton, machine.creation], { PATH: SYSTEMD_PATH }, false);
        if (chown.code !== 0) throw new Error(`chown a rendu ${chown.code ?? "un signal"} — ${derniereLigne(chown.sortie)}`);
        const relance = await machine.redemarrer();
        if (relance.code !== 0) throw new Error(`la station ne redémarre pas (code ${relance.code ?? "signal"}) — ${derniereLigne(relance.sortie)}`);
      }
    } catch (erreur) {
      throw new ConnectionNotMade(`le jeton ne se range pas dans ${machine.jeton} — ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  };

  try {
    if (dansLePath("claude", machine.path) === null) {
      const local = join(home, ".local/bin/claude");
      if (!root) throw new ConnectionNotMade(`\`claude\` n'est pas dans le PATH des unités de la station (${machine.path}) : en root, l'étape l'y pose`);
      if (!existsSync(local)) {
        dire(`installation de \`claude\` sous le compte ${machine.compte}, par l'installeur officiel`);
        const installe = await lancer("bash", ["-c", machine.installeur], "herite");
        if (installe.code !== 0 || !existsSync(local)) throw new ConnectionNotMade(`l'installeur de \`claude\` a échoué (code ${installe.code ?? "signal"}) — sa sortie est au-dessus`);
      }
      try {
        if (lstatSync(machine.lien, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(machine.lien);
        symlinkSync(local, machine.lien);
      } catch (erreur) {
        throw new ConnectionNotMade(`\`claude\` ne se relie pas dans ${machine.lien} — ${erreur instanceof Error ? erreur.message : String(erreur)}`);
      }
      dire(`\`claude\` relié dans le PATH des unités : ${machine.lien} → ${local}`);
    }

    await connectMax({ lancer, claude: "claude", jetonRange: () => Boolean(statSync(machine.jeton, { throwIfNoEntry: false })?.size), ranger, dire });
    throw new Output(REUSSI);
  } catch (erreur) {
    if (!(erreur instanceof ConnectionNotMade)) throw erreur;
    redire(`brigade : connexion Max non faite — ${erreur.message}`);
    throw new Output(ECHEC);
  }
}

const derniereLigne = (sortie: string) => sortie.trim().split("\n").findLast((ligne) => ligne.trim() !== "")?.trim() ?? "";

if (import.meta.main) await inProcess((appel) => principal(appel));
