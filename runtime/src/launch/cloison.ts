import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { engine, ENGINES } from "../engine/index.ts";
import { InvalidConfig } from "../shared/index.ts";
import { FORBIDDEN_READS } from "../bac-a-sable/index.ts";

export type Lancement = { commande: string; args: string[] };

export type Acces = { cwd: string; depot: "ecriture" | "lecture" | null; lit?: string[] };

export type Cloison = {
  bin: string;
  masques: string[];
  identifiants: string;
  jeton: string | null;
  claude: string;
  envelopper(lancement: Lancement, acces: Acces): Lancement;
};

const SOURD = 'trap "" TERM; exec "$@"';
const ENTENDRE = ["env", "--default-signal=TERM"];

const reel = (chemin: string): string => {
  const absolu = resolve(chemin);
  if (existsSync(absolu)) return realpathSync(absolu);
  const parent = dirname(absolu);
  return parent === absolu ? absolu : join(reel(parent), basename(absolu));
};
export const sous = (racine: string, chemin: string) => {
  const vers = relative(reel(racine), reel(chemin));
  return vers === "" || (!vers.startsWith("..") && !isAbsolute(vers));
};

const PRIVES_PAR_DEFAUT = [".cache", ".npm", ".claude.json"];

const MELES = [".local", join(".local", "share"), join(".local", "state")];

const estUn = (chemin: string, quoi: "isFile" | "isDirectory" | "isSymbolicLink"): boolean => {
  try {
    return lstatSync(chemin)[quoi]();
  } catch {
    return false;
  }
};

const amorcer = (source: string, cible: string) => {
  try {
    lstatSync(cible);
    return;
  } catch {
  }
  try {
    copyFileSync(source, cible, constants.COPYFILE_EXCL);
  } catch {
  }
};

export const hiddenDirs = (env: Record<string, string | undefined>): string[] => [...new Set((env.BRIGADE_SANDBOX_HIDDEN ?? "").split(delimiter).filter(Boolean))];

export const privateEntries = (env: Record<string, string | undefined>): string[] => [...new Set([...PRIVES_PAR_DEFAUT, ...(env.BRIGADE_SANDBOX_PRIVATE ?? "").split(":").filter(Boolean)])];

export const claudeDir = (env: Record<string, string | undefined>, home: string): string => env.CLAUDE_CONFIG_DIR || join(home, ".claude");

export function configCloison(env: Record<string, string | undefined>, lieux: { repertoireEtat: string; clone: string }): Cloison | null {
  const bin = env.BRIGADE_SANDBOX_BIN;
  const brut = env.BRIGADE_SANDBOX_HIDDEN ?? "";
  if (!bin) {
    if (brut !== "") throw new InvalidConfig("BRIGADE_SANDBOX_HIDDEN is set without BRIGADE_SANDBOX_BIN: nothing would be hidden — set the path of `bwrap`, or remove the variable");
    return null;
  }
  if (!isAbsolute(bin) || !existsSync(bin)) throw new InvalidConfig(`invalid BRIGADE_SANDBOX_BIN: “${bin}” — expected the absolute path of \`bwrap\` (/usr/bin/bwrap), and it must exist`);
  const home = env.HOME;
  if (!home) throw new InvalidConfig("BRIGADE_SANDBOX_BIN is set, but HOME is not: the partition does not know where the account keeps its credentials");
  const masques = hiddenDirs(env);
  if (masques.length === 0) {
    throw new InvalidConfig(`BRIGADE_SANDBOX_BIN is set without BRIGADE_SANDBOX_HIDDEN: the partition would hide nothing — set the directories that hold the state and the secrets of all projects, separated by “${delimiter}” (/var/lib/brigade${delimiter}/etc/brigade)`);
  }
  const temporaire = resolve(env.TMPDIR || tmpdir());
  if (sous(temporaire, "/usr")) throw new InvalidConfig(`invalid TMPDIR: “${temporaire}” would open the system to writing in the partition — set a temporary directory of its own`);
  for (const masque of masques) {
    const refuser = (pourquoi: string): never => {
      throw new InvalidConfig(`invalid BRIGADE_SANDBOX_HIDDEN: “${masque}” ${pourquoi}`);
    };
    if (!isAbsolute(masque)) refuser("is not an absolute path");
    if (existsSync(masque) && !statSync(masque).isDirectory()) refuser("is not a directory — hide the one that contains it");
    for (const [garde, quoi] of [[home, "the account's home directory: neither `claude` nor `git` would find anything there any more"], ["/tmp", "/tmp"], [temporaire, `the temporary directory (${temporaire})`], ["/usr", "the system"]] as const) {
      if (sous(masque, garde)) refuser(`would hide ${quoi}`);
    }
  }
  const aCouvrir: Array<[string, string | undefined]> = [
    ["BRIGADE_STATE_DIR", lieux.repertoireEtat],
    ["BRIGADE_REPO_DIR", lieux.clone],
    ["BRIGADE_SECRETS_FILE", env.BRIGADE_SECRETS_FILE],
    ["BRIGADE_GITHUB_APPS_DIR", env.BRIGADE_GITHUB_APPS_DIR],
    ...ENGINES.map((one): [string, string | undefined] => [one.credentialVariable, one.credentialFile(env) ?? undefined]),
  ];
  for (const [variable, chemin] of aCouvrir) {
    if (chemin && !masques.some((masque) => sous(masque, chemin))) {
      throw new InvalidConfig(`${variable} (${chemin}) is not under any directory of BRIGADE_SANDBOX_HIDDEN (${masques.join(", ")}): a cook would read it despite the partition — add it there, or move it`);
    }
  }

  const prives = privateEntries(env);
  for (const nom of prives) {
    if (nom.includes("/") || nom === "." || nom === "..") {
      throw new InvalidConfig(`invalid BRIGADE_SANDBOX_PRIVATE: “${nom}” — expected names of entries of the account's home directory, separated by “:” (.cargo:.gradle)`);
    }
  }

  const claude = claudeDir(env, home);
  const identifiants = join(claude, ".credentials.json");
  const prive = join(lieux.repertoireEtat, "claude");
  const jeton = engine.credentialFile(env);
  const autres = ENGINES.filter((one) => one !== engine).flatMap((one) => one.credentialFile(env) ?? []);
  const vide = join(lieux.repertoireEtat, "jeton-vide");
  const compte = join(lieux.repertoireEtat, "compte");
  const interdits = FORBIDDEN_READS.map((chemin) => join(...chemin.split("/")));
  const lie = (option: string, chemin: string) => [option, chemin, chemin];

  const leCompte = (): string[] => {
    mkdirSync(compte, { recursive: true });
    for (const nom of prives) {
      if (estUn(join(home, nom), "isFile")) amorcer(join(home, nom), join(compte, nom));
      else if (!existsSync(join(compte, nom)) && estUn(join(home, nom), "isDirectory")) mkdirSync(join(compte, nom), { recursive: true });
    }
    const rendre = (dossier: string): string[] => {
      let entrees: string[] = [];
      try {
        entrees = readdirSync(join(home, dossier));
      } catch {
      }
      return entrees.flatMap((nom) => {
        const chemin = join(dossier, nom);
        if ((dossier === "" && prives.includes(nom)) || join(home, chemin) === claude) return [];
        if (interdits.includes(chemin)) return [];
        const ancetre = interdits.some((interdit) => interdit.startsWith(`${chemin}/`));
        if (ancetre && estUn(join(home, chemin), "isSymbolicLink")) return [];
        if ((MELES.includes(chemin) || ancetre) && estUn(join(home, chemin), "isDirectory")) {
          if (!estUn(join(compte, chemin), "isDirectory")) {
            rmSync(join(compte, chemin), { recursive: true, force: true });
            mkdirSync(join(compte, chemin));
          }
          return rendre(chemin);
        }
        return lie("--ro-bind-try", join(home, chemin));
      });
    };
    return ["--bind", compte, home, ...rendre("")];
  };

  const leDepot = (cwd: string, ecrit: boolean, lit: string[]): string[] => {
    const option = ecrit ? "--bind" : "--ro-bind";
    if (sous(lieux.clone, cwd)) return lie("--ro-bind", cwd);
    const objets = join(existsSync(join(lieux.clone, ".git")) ? join(lieux.clone, ".git") : lieux.clone, "objects");
    const parent = dirname(resolve(cwd));
    const recouvre = [home, "/tmp", temporaire].some((chemin) => sous(parent, chemin));
    const rendus = recouvre ? [] : lit.filter((fichier) => sous(parent, fichier) && existsSync(fichier));
    return [
      ...(recouvre ? [] : ["--tmpfs", parent]),
      ...["--tmpfs", lieux.clone, ...(existsSync(objets) ? lie("--ro-bind", objets) : []), "--remount-ro", lieux.clone],
      ...lie(option, cwd),
      ...rendus.flatMap((fichier) => lie("--ro-bind", fichier)),
      ...(recouvre ? [] : ["--remount-ro", parent]),
    ];
  };

  return {
    bin,
    masques,
    identifiants,
    jeton,
    claude: prive,
    envelopper({ commande, args }, acces) {
      mkdirSync(prive, { recursive: true });
      if ((jeton !== null || autres.length > 0) && !(estUn(vide, "isFile") && statSync(vide).size === 0)) {
        rmSync(vide, { recursive: true, force: true });
        writeFileSync(vide, "", { flag: "wx", mode: 0o400 });
      }
      return {
        commande: "/bin/sh",
        args: [
          "-c",
          SOURD,
          "brigade",
          bin,
          "--die-with-parent",
          "--unshare-pid",
          ...["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"],
          ...lie("--bind", "/tmp"),
          ...(sous("/tmp", temporaire) || !existsSync(temporaire) ? [] : lie("--bind", temporaire)),
          ...leCompte(),
          ...masques.filter((masque) => existsSync(masque)).flatMap((masque) => ["--tmpfs", masque]),
          ...["--bind", prive, claude],
          ...lie("--ro-bind-try", identifiants),
          ...[...(jeton === null ? [] : [jeton]), ...autres].flatMap((fichier) => ["--ro-bind", vide, fichier]),
          ...(acces.lit ?? []).flatMap((fichier) => lie("--ro-bind", fichier)),
          ...(acces.depot === null ? [] : leDepot(acces.cwd, acces.depot === "ecriture", acces.lit ?? [])),
          ...["--chdir", acces.cwd, "--"],
          ...ENTENDRE,
          commande,
          ...args,
        ],
      };
    },
  };
}

export function envelopper(cloison: Cloison | null | undefined, lancement: Lancement, acces: Acces): Lancement {
  return cloison ? cloison.envelopper(lancement, acces) : lancement;
}
