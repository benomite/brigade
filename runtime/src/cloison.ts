// La cloison d'un lancement : ce que le runtime met autour de tout ce qu'il
// lance pour le compte du projet ou du modèle — setup, cook, gates, reviewer,
// juges. Sans image ni démon : `bwrap` (bubblewrap) donne à chaque lancement
// son espace de montage et son espace de process. La frontière passe entre le
// runtime et ce qu'il lance : ce que lui seul doit lire (l'état, les secrets
// et les clés de tous les projets) est masqué, et rien n'est rendu que le
// worktree du lancement. Seul module qui sait comment `bwrap` se pilote.
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { engine, ENGINES } from "./engine/index.ts";
import { InvalidConfig } from "./invalid-config.ts";
import { LECTURES_INTERDITES } from "./bac-a-sable/configuration.ts";

export type Lancement = { commande: string; args: string[] };

// Ce qu'un lancement retrouve de ce qui est masqué. `depot` : son répertoire
// est le dépôt d'un ticket — rendu avec les objets du clone en lecture seule, en
// écriture pour qui y travaille (setup, cook, gates), en lecture pour qui le relit. Nul : il
// part d'un répertoire que la cloison ne masque pas. `lit` : d'autres fichiers
// rendus en lecture seule.
export type Acces = { cwd: string; depot: "ecriture" | "lecture" | null; lit?: string[] };

export type Cloison = {
  bin: string;
  // Les répertoires dont un lancement ne voit qu'une place vide.
  masques: string[];
  // Les identifiants du compte Max, montés en lecture seule.
  identifiants: string;
  // Le fichier du jeton longue durée, recouvert d'un fichier vide en lecture
  // seule — null sans jeton.
  jeton: string | null;
  // Le `~/.claude` du projet, monté à la place de celui du compte.
  claude: string;
  envelopper(lancement: Lancement, acces: Acces): Lancement;
};

// Le superviseur arrête un cook par SIGTERM au groupe, puis SIGKILL après la
// grâce. `bwrap` ne relaie aucun signal : atteint par le SIGTERM, il mourrait
// en emportant le cook, sans grâce. Il part donc sourd à SIGTERM — et la
// commande retrouve le sien, par `env` (coreutils 8.32 au moins).
const SOURD = 'trap "" TERM; exec "$@"';
const ENTENDRE = ["env", "--default-signal=TERM"];

// Le chemin sans ses liens — jusqu'où il existe : ce qui n'est pas encore
// posé se compare quand même à ce qui l'est.
const reel = (chemin: string): string => {
  const absolu = resolve(chemin);
  if (existsSync(absolu)) return realpathSync(absolu);
  const parent = dirname(absolu);
  return parent === absolu ? absolu : join(reel(parent), basename(absolu));
};
// Vrai si `chemin` est `racine` ou se trouve sous elle, liens résolus.
export const sous = (racine: string, chemin: string) => {
  const vers = relative(reel(racine), reel(chemin));
  return vers === "" || (!vers.startsWith("..") && !isAbsolute(vers));
};

// Ce qui, dans le répertoire du compte, s'écrit : les caches, et l'état que
// `claude` tient hors de `~/.claude`. Le projet en a les siens ; le reste du
// compte lui est rendu en lecture seule.
const PRIVES_PAR_DEFAUT = [".cache", ".npm", ".claude.json"];

// Ce que les outils écrivent sous `~` hors de `~/.cache` : leurs données et
// leur état (`~/.local/share/pnpm`, le store de pnpm). Ces répertoires sont au
// projet, comme le compte, et chaque entrée du vrai y est rendue en lecture
// seule : un outil y crée la sienne, le binaire `claude` posé sous
// `~/.local/bin` reste celui du compte. Un répertoire n'y est mêlé que sous
// un parent qui l'est.
const MELES = [".local", join(".local", "share"), join(".local", "state")];

const estUn = (chemin: string, quoi: "isFile" | "isDirectory" | "isSymbolicLink"): boolean => {
  try {
    return lstatSync(chemin)[quoi]();
  } catch {
    return false;
  }
};

// Pose `source` à `cible` si rien n'y est — pas même un lien, qu'un cook
// aurait laissé là pour faire écrire le runtime ailleurs.
const amorcer = (source: string, cible: string) => {
  // Sous Windows, la copie exclusive suit un lien mort et écrit là où il mène :
  // ce qui est déjà à `cible`, lien compris, y reste.
  try {
    lstatSync(cible);
    return;
  } catch {
    // Rien n'y est.
  }
  try {
    copyFileSync(source, cible, constants.COPYFILE_EXCL);
  } catch {
    // Déjà là, ou rien à copier.
  }
};

// Les répertoires que `BRIGADE_SANDBOX_HIDDEN` masque : la liste que tout lancement du runtime cache, git d'un ticket compris.
export const hiddenDirs = (env: Record<string, string | undefined>): string[] => [...new Set((env.BRIGADE_SANDBOX_HIDDEN ?? "").split(delimiter).filter(Boolean))];

// Les entrées du répertoire du compte que la cloison remplace par les siennes : les défauts et `BRIGADE_SANDBOX_PRIVATE`.
export const privateEntries = (env: Record<string, string | undefined>): string[] => [...new Set([...PRIVES_PAR_DEFAUT, ...(env.BRIGADE_SANDBOX_PRIVATE ?? "").split(":").filter(Boolean)])];

// Le vrai dossier de `claude` (ses transcripts, sa mémoire, ses identifiants), que la cloison remplace par celui du projet.
export const claudeDir = (env: Record<string, string | undefined>, home: string): string => env.CLAUDE_CONFIG_DIR || join(home, ".claude");

// Lit `BRIGADE_SANDBOX_BIN` et `BRIGADE_SANDBOX_HIDDEN`. Sans le binaire,
// null : rien n'est cloisonné, et le runtime le dit. Une cloison qui laisserait
// dehors ce qu'elle doit cacher est un refus de démarrer.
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
  // Séparés comme les chemins d'un PATH : `:` en POSIX.
  const masques = hiddenDirs(env);
  if (masques.length === 0) {
    throw new InvalidConfig(`BRIGADE_SANDBOX_BIN is set without BRIGADE_SANDBOX_HIDDEN: the partition would hide nothing — set the directories that hold the state and the secrets of all projects, separated by “${delimiter}” (/var/lib/brigade${delimiter}/etc/brigade)`);
  }
  // Le répertoire temporaire du runtime, là où lui et ce qu'il lance écrivent
  // (le juge y part, `$TMPDIR` d'un cook y mène) : rendu en écriture comme
  // /tmp. Hors de /tmp — /dev/shm, que `--dev` remplace —, il ne serait sinon
  // qu'une place vide.
  const temporaire = resolve(env.TMPDIR || tmpdir());
  if (sous(temporaire, "/usr")) throw new InvalidConfig(`invalid TMPDIR: “${temporaire}” would open the system to writing in the partition — set a temporary directory of its own`);
  for (const masque of masques) {
    const refuser = (pourquoi: string): never => {
      throw new InvalidConfig(`invalid BRIGADE_SANDBOX_HIDDEN: “${masque}” ${pourquoi}`);
    };
    if (!isAbsolute(masque)) refuser("is not an absolute path");
    // Un répertoire vide prend sa place : un fichier ne se masque pas ainsi,
    // et `bwrap` refuserait chaque lancement.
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
  // Ce qui est au projet, là où la cloison le masque : un lancement ne le
  // retrouve que monté à sa place. Le `~/.claude` du projet — ni les
  // transcripts ni la mémoire d'un autre ; son répertoire de compte, où
  // s'écrit ce qui ne peut pas s'écrire dans le vrai.
  const prive = join(lieux.repertoireEtat, "claude");
  // Le jeton longue durée de la connexion Max : `claude` le reçoit par son
  // environnement, pas par son fichier. Masqué avec son répertoire, le fichier
  // est en plus recouvert d'un fichier vide, en lecture seule : lu, il ne dit
  // rien ; écrit, il refuse — comme les identifiants du compte.
  const jeton = engine.credentialFile(env);
  // Les fichiers d'identifiants des autres moteurs (la clé d'API) : cachés de même.
  const autres = ENGINES.filter((one) => one !== engine).flatMap((one) => one.credentialFile(env) ?? []);
  const vide = join(lieux.repertoireEtat, "jeton-vide");
  const compte = join(lieux.repertoireEtat, "compte");
  const interdits = LECTURES_INTERDITES.map((chemin) => join(...chemin.split("/")));
  const lie = (option: string, chemin: string) => [option, chemin, chemin];

  // Le répertoire du compte, vu d'un lancement : celui du projet, inscriptible,
  // et par-dessus chaque entrée du vrai, en lecture seule. Rien de ce qu'un
  // cook écrit n'arrive donc dans le vrai — que le `git`, le `gh` et le
  // `claude` du runtime lisent et exécutent hors cloison (`~/.gitconfig`, une
  // chaîne d'outils, le binaire `claude` lui-même).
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
        // Un compte sans répertoire : rien à rendre.
      }
      return entrees.flatMap((nom) => {
        const chemin = join(dossier, nom);
        if ((dossier === "" && prives.includes(nom)) || join(home, chemin) === claude) return [];
        // Ce que macOS refuse à un cook (`LECTURES_INTERDITES`) n'est pas rendu : il n'y trouve que la place vide du projet.
        if (interdits.includes(chemin)) return [];
        const ancetre = interdits.some((interdit) => interdit.startsWith(`${chemin}/`));
        // Le parent d'un interdit (`.config` pour `.config/gh`) est mêlé comme `.local` ; un lien n'est pas suivi, il n'est pas rendu.
        if (ancetre && estUn(join(home, chemin), "isSymbolicLink")) return [];
        if ((MELES.includes(chemin) || ancetre) && estUn(join(home, chemin), "isDirectory")) {
          // Un vrai répertoire, celui du projet : ce qu'un cook y aurait
          // laissé à la place, un lien, ne fait pas écrire le runtime ni
          // monter `bwrap` ailleurs.
          if (!estUn(join(compte, chemin), "isDirectory")) {
            rmSync(join(compte, chemin), { recursive: true, force: true });
            mkdirSync(join(compte, chemin));
          }
          return rendre(chemin);
        }
        // `-try` : un lien qui ne mène nulle part, ou une entrée partie depuis
        // la lecture du répertoire, n'est pas rendu — et ne fait pas mourir `bwrap`.
        return lie("--ro-bind-try", join(home, chemin));
      });
    };
    return ["--bind", compte, home, ...rendre("")];
  };

  // Le dépôt d'un lancement : son répertoire est le dépôt du ticket, qui emprunte les objets du clone. Le clone n'est
  // rendu qu'en lecture seule, réduit à ses `objects` : ni sa `config`, ni ses `hooks`, ni ses références, ni les autres
  // tickets ne s'y lisent ni ne s'y écrivent. Le répertoire est en écriture pour qui y travaille, en lecture pour qui le relit.
  // Un lancement qui part du clone lui-même (le manager, le superviseur) le relit tel quel, en lecture seule.
  const leDepot = (cwd: string, ecrit: boolean, lit: string[]): string[] => {
    const option = ecrit ? "--bind" : "--ro-bind";
    if (sous(lieux.clone, cwd)) return lie("--ro-bind", cwd);
    // Un clone nu est son propre `.git`.
    const objets = join(existsSync(join(lieux.clone, ".git")) ? join(lieux.clone, ".git") : lieux.clone, "objects");
    // Les autres tickets sont une place vide, sauf là où elle recouvrirait ce qu'un lancement doit retrouver.
    const parent = dirname(resolve(cwd));
    const recouvre = [home, "/tmp", temporaire].some((chemin) => sous(parent, chemin));
    // Les fichiers rendus qui sont dans cette place vide (la réponse de la cuisine, à côté du worktree) y sont reposés, en lecture seule.
    const rendus = recouvre ? [] : lit.filter((fichier) => sous(parent, fichier) && existsSync(fichier));
    return [
      ...(recouvre ? [] : ["--tmpfs", parent]),
      ...["--tmpfs", lieux.clone, ...(existsSync(objets) ? lie("--ro-bind", objets) : []), "--remount-ro", lieux.clone],
      ...lie(option, cwd),
      ...rendus.flatMap((fichier) => lie("--ro-bind", fichier)),
      // Une fois garnies : `bwrap` ne pose plus de point de montage dans une place en lecture seule.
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
      // Vide et à lui : ce qui serait là d'autre — un contenu, un lien — part.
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
          // Ses process seulement : ni `ps` ni `/proc/<pid>/environ` ne lui
          // montrent un autre cook.
          "--unshare-pid",
          // Dans l'ordre : un montage recouvre ceux qui le précèdent.
          ...["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"],
          ...lie("--bind", "/tmp"),
          ...(sous("/tmp", temporaire) || !existsSync(temporaire) ? [] : lie("--bind", temporaire)),
          ...leCompte(),
          // Un répertoire qui n'existe pas ne cache rien, et `bwrap` ne peut
          // pas le créer sur une machine en lecture seule : il échouerait.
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

// Le lancement tel qu'il part : dans la cloison s'il y en a une, tel quel sinon.
export function envelopper(cloison: Cloison | null | undefined, lancement: Lancement, acces: Acces): Lancement {
  return cloison ? cloison.envelopper(lancement, acces) : lancement;
}
