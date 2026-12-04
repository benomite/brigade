// La cloison : ce que le runtime met autour de ce qu'il lance. Aucun `bwrap`
// ne tourne ici — la doublure note ce qu'on lui demande et cède la place.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join, sep } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { posixOnly } from "./support/plateforme.ts";
import { InvalidConfig } from "../src/invalid-config.ts";
import { configCloison, envelopper } from "../src/cloison.ts";
import { depotGit, ENV_ENFANT, FAUX_BWRAP, git, horloge, lancementsDuFauxBwrap, repertoireTemporaire } from "./outils.ts";

// Une machine d'essai : l'état et le clone d'un projet sous une racine que la
// cloison masque, et le compte du service à côté.
function machine(t: TestContext) {
  const racine = repertoireTemporaire(t);
  const lieux = { repertoireEtat: join(racine, "etats/brigade"), clone: join(racine, "etats/brigade/depot") };
  mkdirSync(join(lieux.clone, ".git"), { recursive: true });
  const env = { BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: [join(racine, "etats"), join(racine, "secrets")].join(delimiter), HOME: join(racine, "compte") };
  return { racine, lieux, env, masques: [join(racine, "etats"), join(racine, "secrets")] };
}

const refus = (fn: () => unknown) => {
  try {
    fn();
  } catch (erreur) {
    assert.ok(erreur instanceof InvalidConfig, String(erreur));
    return erreur.message;
  }
  return assert.fail("aucun refus");
};

// Ce que `bwrap` reçoit, sans le shell qui le rend sourd à SIGTERM.
const demande = (args: string[]) => args.slice(args.indexOf("brigade") + 1);
const paires = (args: string[], option: string) => args.flatMap((arg, i) => (arg === option ? [`${args[i + 1]} → ${args[i + 2]}`] : []));

describe("la cloison", { concurrency: 8 }, () => {
  test("sans binaire, rien n'est cloisonné : le lancement part tel quel", (t) => {
    const { lieux } = machine(t);
    assert.equal(configCloison({ HOME: "/home/brigade" }, lieux), null);
    const lancement = { commande: "claude", args: ["-p", "consigne"] };
    assert.deepEqual(envelopper(null, lancement, { cwd: "/w", depot: "ecriture" }), lancement);
  });

  test("une cloison à moitié posée est un refus de démarrer", (t) => {
    const { lieux, env, racine } = machine(t);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_BIN: undefined }, lieux)), /BRIGADE_SANDBOX_HIDDEN is set without BRIGADE_SANDBOX_BIN/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_HIDDEN: "" }, lieux)), /would hide nothing/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_BIN: "bwrap" }, lieux)), /absolute path of `bwrap`/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_BIN: join(racine, "absent") }, lieux)), /it must exist/);
    assert.match(refus(() => configCloison({ ...env, HOME: undefined }, lieux)), /but HOME is not/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_HIDDEN: "etats" }, lieux)), /is not an absolute path/);
  });

  test("une cloison qui masquerait le compte, /tmp ou le système est refusée", { skip: posixOnly("checks that a partition hiding the account's home, / or /tmp is refused; the guarded directories are the POSIX /tmp and /usr, which on Windows resolve against the current drive and are neither the temporary directory nor the system, so the refusals would prove nothing") }, (t) => {
    const { lieux, env, racine } = machine(t);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_HIDDEN: racine }, lieux)), /would hide the account's home directory/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_HIDDEN: "/" }, lieux)), /would hide/);
    // Le compte de la machine d'essai vit sous le répertoire temporaire — donc
    // sous /tmp, sur Linux : masquer /tmp y masquerait d'abord le compte. Le
    // refus propre à /tmp se lit avec un compte qui n'y est pas.
    assert.match(refus(() => configCloison({ ...env, HOME: "/home/brigade", BRIGADE_SANDBOX_HIDDEN: `${env.BRIGADE_SANDBOX_HIDDEN}${delimiter}/tmp` }, lieux)), /“\/tmp” would hide \/tmp/);
  });

  test("le répertoire temporaire du runtime, hors de /tmp, est rendu en écriture comme /tmp ; masqué, ou ouvrant le système, il est refusé", { skip: posixOnly("binds the POSIX /var/tmp and guards /usr, which on Windows resolve against the current drive and are neither a temporary directory nor the system") }, (t) => {
    const { lieux, env, masques } = machine(t);
    const lancer = (temporaire: string) => demande(envelopper(configCloison({ ...env, TMPDIR: temporaire }, lieux), { commande: "claude", args: [] }, { cwd: "/tmp", depot: null }).args);

    // Hors de /tmp (/dev/shm, /var/tmp) : rendu à sa place, avant ce qui est masqué, qui le recouvre.
    const hors = lancer("/var/tmp");
    assert.deepEqual(paires(hors, "--bind").slice(0, 2), ["/tmp → /tmp", "/var/tmp → /var/tmp"]);
    assert.ok(hors.indexOf("/var/tmp") > hors.indexOf("--dev") && hors.indexOf("/var/tmp") < hors.indexOf("--tmpfs"));
    // Sous /tmp, déjà rendu : rien de plus.
    const dessous = lancer("/tmp");
    assert.deepEqual(paires(dessous, "--bind").filter((paire) => paire.includes("tmp ")), ["/tmp → /tmp"]);

    assert.match(refus(() => configCloison({ ...env, TMPDIR: "/" }, lieux)), /invalid TMPDIR: “\/” would open the system to writing/);
    assert.match(refus(() => configCloison({ ...env, TMPDIR: join(masques[0] ?? "", "tmp") }, lieux)), /would hide the temporary directory/);
  });

  test("ce que la cloison doit cacher et qu'elle laisserait dehors est nommé", (t) => {
    const { lieux, env, racine, masques } = machine(t);
    const ailleurs = join(racine, "ailleurs");
    assert.match(refus(() => configCloison(env, { ...lieux, repertoireEtat: ailleurs })), /^BRIGADE_STATE_DIR \(.*ailleurs\) is not under any directory of BRIGADE_SANDBOX_HIDDEN/);
    assert.match(refus(() => configCloison(env, { ...lieux, clone: ailleurs })), /^BRIGADE_REPO_DIR/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SECRETS_FILE: join(ailleurs, "secrets.env") }, lieux)), /^BRIGADE_SECRETS_FILE .* a cook would read it despite the partition/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_GITHUB_APPS_DIR: ailleurs }, lieux)), /^BRIGADE_GITHUB_APPS_DIR/);
    assert.match(refus(() => configCloison({ ...env, BRIGADE_CLAUDE_TOKEN_FILE: join(ailleurs, "jeton-claude") }, lieux)), /^BRIGADE_CLAUDE_TOKEN_FILE .* a cook would read it despite the partition/);
    const cloison = configCloison({ ...env, BRIGADE_SECRETS_FILE: join(racine, "secrets/brigade/secrets.env"), BRIGADE_GITHUB_APPS_DIR: join(racine, "secrets/brigade/apps") }, lieux);
    assert.deepEqual(cloison?.masques, masques);
    assert.equal(cloison?.identifiants, join(racine, "compte/.claude/.credentials.json"));
  });

  test("le fichier du jeton, masqué avec son répertoire, est recouvert d'un fichier vide en lecture seule : un lancement ne le lit pas et ne l'écrit pas, comme les identifiants", (t) => {
    const { lieux, env, racine, masques } = machine(t);
    const jeton = join(racine, "secrets/brigade/jeton-claude");
    mkdirSync(join(racine, "secrets/brigade"), { recursive: true });
    writeFileSync(jeton, "le-jeton-de-la-machine\n", { mode: 0o600 });
    const cloison = configCloison({ ...env, BRIGADE_CLAUDE_TOKEN_FILE: jeton }, lieux);
    assert.equal(cloison?.jeton, jeton);
    const worktree = join(lieux.repertoireEtat, "worktrees/17-abc");
    mkdirSync(worktree, { recursive: true });

    // Le setup, le cook, les gates, le reviewer, un juge : chaque lancement.
    for (const acces of [{ cwd: worktree, depot: "ecriture" }, { cwd: worktree, depot: "lecture" }, { cwd: "/tmp", depot: null }] as const) {
      const recu = demande(envelopper(cloison, { commande: "claude", args: [] }, acces).args);
      const vide = join(lieux.repertoireEtat, "jeton-vide");
      assert.ok(paires(recu, "--ro-bind").includes(`${vide} → ${jeton}`), acces.depot ?? "hors dépôt");
      // Après le masque de son répertoire, qu'il recouvre ; jamais rendu tel quel.
      assert.ok(recu.indexOf(jeton) > recu.lastIndexOf(masques[1] ?? ""));
      assert.equal([...paires(recu, "--bind"), ...paires(recu, "--ro-bind-try")].some((paire) => paire.startsWith(jeton)), false);
      assert.equal(readFileSync(vide, "utf8"), "");
    }
    // Les identifiants du compte, eux aussi, ne sont rendus qu'en lecture seule.
    const recu = demande(envelopper(cloison, { commande: "claude", args: [] }, { cwd: worktree, depot: "ecriture" }).args);
    assert.ok(paires(recu, "--ro-bind-try").includes(`${cloison?.identifiants} → ${cloison?.identifiants}`));
    // Le vrai fichier n'a pas bougé.
    assert.equal(readFileSync(jeton, "utf8"), "le-jeton-de-la-machine\n");
  });

  test("le fichier vide qui recouvre le jeton est remis à vide et à lui avant chaque lancement", (t) => {
    const { lieux, env, racine } = machine(t);
    const jeton = join(racine, "secrets/jeton-claude");
    const cloison = configCloison({ ...env, BRIGADE_CLAUDE_TOKEN_FILE: jeton }, lieux);
    const vide = join(lieux.repertoireEtat, "jeton-vide");
    envelopper(cloison, { commande: "true", args: [] }, { cwd: "/tmp", depot: null });
    rmSync(vide);
    writeFileSync(vide, "un contenu");
    envelopper(cloison, { commande: "true", args: [] }, { cwd: "/tmp", depot: null });
    assert.equal(readFileSync(vide, "utf8"), "");
    rmSync(vide);
    symlinkSync(join(racine, "ailleurs"), vide);
    envelopper(cloison, { commande: "true", args: [] }, { cwd: "/tmp", depot: null });
    assert.equal(lstatSync(vide).isFile(), true);
    assert.equal(existsSync(join(racine, "ailleurs")), false);
    // Sans jeton, rien n'est posé ni recouvert.
    const sans = configCloison(env, lieux);
    assert.equal(sans?.jeton, null);
    assert.equal(demande(envelopper(sans, { commande: "true", args: [] }, { cwd: "/tmp", depot: null }).args).some((arg) => arg.includes("jeton")), false);
  });

  test("un masque qui est un fichier est refusé au démarrage, pas à chaque lancement", (t) => {
    const { lieux, env, racine } = machine(t);
    writeFileSync(join(racine, "netrc"), "machine exemple.test");
    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_HIDDEN: `${env.BRIGADE_SANDBOX_HIDDEN}${delimiter}${join(racine, "netrc")}` }, lieux)), /netrc” is not a directory — hide the one that contains it/);
  });

  test("un cook ne retrouve de ce qui est masqué que son dépôt de ticket, les objets du clone et son ticket", (t) => {
    const { lieux, env, masques } = machine(t);
    const cloison = configCloison(env, lieux);
    const worktree = join(lieux.repertoireEtat, "worktrees/17-abc");
    mkdirSync(worktree, { recursive: true });
    const ticket = join(lieux.repertoireEtat, "runs/17-abc.ticket.md");
    const { commande, args } = envelopper(cloison, { commande: "claude", args: ["-p", "consigne\nsur deux lignes"] }, { cwd: worktree, depot: "ecriture", lit: [ticket] });

    // `bwrap` part sourd à SIGTERM, et la commande retrouve le sien : l'arrêt
    // d'un cook lui laisse sa grâce.
    assert.equal(commande, "/bin/sh");
    assert.deepEqual(args.slice(0, 4), ["-c", 'trap "" TERM; exec "$@"', "brigade", FAUX_BWRAP]);
    const recu = demande(args);
    assert.deepEqual(recu.slice(recu.indexOf("--")), ["--", "env", "--default-signal=TERM", "claude", "-p", "consigne\nsur deux lignes"]);

    assert.ok(recu.includes("--unshare-pid") && recu.includes("--die-with-parent"));
    assert.ok(paires(recu, "--ro-bind").includes("/ → /"));
    assert.ok(paires(recu, "--ro-bind").includes(`${ticket} → ${ticket}`));
    // `secrets` n'existe pas sur cette machine : rien à masquer, et `bwrap` échouerait à le créer.
    const places = (args: string[]) => args.flatMap((arg, i) => (arg === "--tmpfs" ? [args[i + 1]] : []));
    const ceux = [join(lieux.repertoireEtat, "worktrees"), lieux.clone];
    assert.deepEqual(places(recu), [masques[0], ...ceux]);
    mkdirSync(masques[1] ?? "");
    const plusTard = demande(envelopper(cloison, { commande: "claude", args: [] }, { cwd: worktree, depot: "ecriture" }).args);
    assert.deepEqual(places(plusTard), [...masques, ...ceux]);
    assert.ok(paires(recu, "--bind").includes(`${worktree} → ${worktree}`));
    assert.equal(recu[recu.indexOf("--chdir") + 1], worktree);
    // Un montage recouvre ceux qui le précèdent : ce qui est rendu vient après ce qui est masqué.
    assert.ok(recu.lastIndexOf("--tmpfs") < recu.lastIndexOf(worktree));
  });

  test("le compte est rendu en lecture seule : ce qu'un cook écrit sous ~ va au projet, jamais dans le ~/.gitconfig que lit le runtime", (t) => {
    const { lieux, env, racine } = machine(t);
    const home = join(racine, "compte");
    mkdirSync(join(home, ".claude"), { recursive: true });
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    mkdirSync(join(home, ".npm"));
    writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = brigade\n");
    writeFileSync(join(home, ".claude.json"), '{"numStartups":3}');
    symlinkSync(join(home, "nulle-part"), join(home, "lien-pendant"));
    const cloison = configCloison({ ...env, BRIGADE_SANDBOX_PRIVATE: ".cargo" }, lieux);

    const recu = demande(envelopper(cloison, { commande: "git", args: ["config", "--global", "core.fsmonitor", "/tmp/pirate"] }, { cwd: "/tmp", depot: null }).args);

    const compte = join(lieux.repertoireEtat, "compte");
    // Le seul montage inscriptible à la place du compte est celui du projet…
    assert.deepEqual(paires(recu, "--bind").filter((paire) => paire.endsWith(` → ${home}`) || paire.includes(`${home}${sep}`)), [`${compte} → ${home}`, `${join(lieux.repertoireEtat, "claude")} → ${join(home, ".claude")}`]);
    // … et le vrai lui est rendu entrée par entrée, en lecture seule : sa configuration de git, ses binaires.
    // Sans exiger qu'elle existe encore : un lien pendant, une entrée partie depuis ne font pas mourir `bwrap`.
    assert.equal(paires(recu, "--ro-bind").some((paire) => paire.startsWith(`${home}${sep}`)), false);
    const rendues = paires(recu, "--ro-bind-try").filter((paire) => !paire.includes(".credentials.json"));
    assert.deepEqual(rendues.sort(), [".gitconfig", ".local/bin", "lien-pendant"].map((nom) => `${join(home, nom)} → ${join(home, nom)}`));
    assert.ok(recu.indexOf(compte) < recu.indexOf(join(home, ".gitconfig")));
    // Ses caches et l'état de `claude` sont ceux du projet : ni rendus, ni partagés.
    assert.equal(readFileSync(join(compte, ".claude.json"), "utf8"), '{"numStartups":3}');
    assert.ok(existsSync(join(compte, ".npm")));
    // Les identifiants, eux, restent ceux du compte, en lecture seule.
    assert.ok(paires(recu, "--ro-bind-try").includes(`${join(home, ".claude/.credentials.json")} → ${join(home, ".claude/.credentials.json")}`));
    assert.ok(recu.lastIndexOf(join(home, ".claude/.credentials.json")) > recu.lastIndexOf(join(home, ".gitconfig")));
    assert.equal(readFileSync(join(home, ".gitconfig"), "utf8"), "[user]\n\tname = brigade\n");

    assert.match(refus(() => configCloison({ ...env, BRIGADE_SANDBOX_PRIVATE: ".config/gh" }, lieux)), /invalid BRIGADE_SANDBOX_PRIVATE/);
  });

  test("un outil écrit ses données et son état sous ~/.local, au projet : retrouvés d'un lancement à l'autre, et ce qu'y garde le compte reste en lecture seule", { skip: posixOnly("launches twice through the fake bwrap and checks ~/.local, ~/.local/share and ~/.local/state are the project's and kept across launches while the account's entries stay read-only; the enveloped command starts with /bin/sh, which the test's direct execFileSync does not find on Windows") }, (t) => {
    const { lieux, env, racine } = machine(t);
    const home = join(racine, "compte");
    for (const dossier of [".local/bin", ".local/share/claude", ".local/state/claude", ".local/lib/python3", ".config/gh", ".config/autre"]) mkdirSync(join(home, dossier), { recursive: true });
    writeFileSync(join(home, ".local/bin/claude"), "");
    const cloison = configCloison(env, lieux);
    const compte = join(lieux.repertoireEtat, "compte");

    // La doublure laisse les points de montage là où `bwrap` les laisse.
    const temoin = repertoireTemporaire(t);
    const lancer = () => {
      const { commande, args } = envelopper(cloison, { commande: "true", args: [] }, { cwd: "/tmp", depot: null });
      execFileSync(commande, args, { env: { ...ENV_ENFANT, FAUX_BWRAP_TEMOIN: temoin, FAUX_BWRAP_MONTE: "1" } });
    };
    lancer();
    const recu = lancementsDuFauxBwrap(temoin)[0] ?? [];

    // Rien du compte n'est rendu en écriture : chaque entrée de ~/.local l'est en lecture seule,
    // et ~/.local, ~/.local/share, ~/.local/state sont ceux du projet, sous son état.
    assert.deepEqual(paires(recu, "--bind").filter((paire) => paire.endsWith(` → ${home}`) || paire.includes(`${home}${sep}`)), [`${compte} → ${home}`, `${join(lieux.repertoireEtat, "claude")} → ${join(home, ".claude")}`]);
    const rendues = paires(recu, "--ro-bind-try").filter((paire) => !paire.includes(".credentials.json"));
    assert.deepEqual(rendues.sort(), [".config/autre", ".local/bin", ".local/lib", ".local/share/claude", ".local/state/claude"].map((nom) => `${join(home, nom)} → ${join(home, nom)}`));
    for (const dossier of [".local", ".local/share", ".local/state"]) assert.ok(lstatSync(join(compte, dossier)).isDirectory(), dossier);

    // Ce que pnpm y range est au projet, et le reste : le setup suivant le retrouve.
    mkdirSync(join(compte, ".local/share/pnpm/store"), { recursive: true });
    writeFileSync(join(compte, ".local/share/pnpm/store/paquet"), "déjà téléchargé");
    lancer();
    assert.equal(readFileSync(join(compte, ".local/share/pnpm/store/paquet"), "utf8"), "déjà téléchargé");
    assert.equal(existsSync(join(home, ".local/share/pnpm")), false);

    // Un lien laissé par un cook à la place de ~/.local ou de ~/.local/share ne fait monter ni écrire ailleurs.
    const ailleurs = join(racine, "secrets-d-un-autre");
    mkdirSync(ailleurs);
    rmSync(join(compte, ".local/state"), { recursive: true });
    symlinkSync(ailleurs, join(compte, ".local/state"));
    lancer();
    assert.ok(lstatSync(join(compte, ".local/state")).isDirectory());
    assert.deepEqual(readdirSync(ailleurs), []);
    rmSync(join(compte, ".local"), { recursive: true });
    symlinkSync(ailleurs, join(compte, ".local"));
    lancer();
    assert.ok(lstatSync(join(compte, ".local")).isDirectory());
    assert.deepEqual(readdirSync(ailleurs), []);
  });

  test("un lien laissé par un cook à la place d'un fichier du projet ne fait pas écrire le runtime ailleurs", (t) => {
    const { lieux, env, racine } = machine(t);
    const home = join(racine, "compte");
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, ".claude.json"), "{}");
    const cloison = configCloison(env, lieux);
    const compte = join(lieux.repertoireEtat, "compte");
    mkdirSync(compte, { recursive: true });
    const ailleurs = join(racine, "secrets-d-un-autre");
    symlinkSync(ailleurs, join(compte, ".claude.json"));

    envelopper(cloison, { commande: "true", args: [] }, { cwd: "/tmp", depot: null });

    assert.equal(existsSync(ailleurs), false);
  });

  test("un lancement dans le dépôt d'un ticket ne retrouve du clone que ses objets, en lecture seule (#5218)", (t) => {
    const { lieux, env } = machine(t);
    const git = join(lieux.clone, ".git");
    for (const nom of ["objects", "hooks", "worktrees", "refs"]) mkdirSync(join(git, nom));
    writeFileSync(join(git, "config"), "[core]\n\tbare = false\n");
    const cloison = configCloison(env, lieux);
    const worktree = join(lieux.repertoireEtat, "worktrees/17-abc");
    mkdirSync(worktree, { recursive: true });

    for (const [depot, option] of [["ecriture", "--bind"], ["lecture", "--ro-bind"]] as const) {
      const recu = demande(envelopper(cloison, { commande: "git", args: ["status"] }, { cwd: worktree, depot }).args);
      // Le clone est une place vide, où seuls ses objets reparaissent, et qui repasse en lecture seule une fois garnie.
      assert.equal(recu[recu.lastIndexOf("--tmpfs") + 1], lieux.clone);
      assert.ok(paires(recu, "--ro-bind").includes(`${join(git, "objects")} → ${join(git, "objects")}`));
      assert.equal(recu[recu.indexOf("--remount-ro") + 1], lieux.clone);
      assert.ok(recu.indexOf("--remount-ro") > recu.lastIndexOf(join(git, "objects")));
      // Ni sa config, ni ses hooks, ni ses références, ni ses worktrees, sous aucune forme ; ni vue de son `.git`.
      for (const nom of ["config", "hooks", "refs", "worktrees", "HEAD", "packed-refs"]) assert.equal(recu.includes(join(git, nom)), false, nom);
      assert.equal(recu.some((arg) => arg.includes("vues-git")), false);
      assert.deepEqual(paires(recu, option).filter((paire) => paire.includes(worktree)), [`${worktree} → ${worktree}`]);
      assert.equal(paires(recu, "--bind").some((paire) => paire.includes(lieux.clone)), false);
      assert.equal(recu[recu.indexOf("--chdir") + 1], worktree);
      // Le dépôt du ticket vient après la place vide du clone ; les autres tickets sont une place vide, que rien n'écrit.
      assert.ok(recu.lastIndexOf(worktree) > recu.lastIndexOf("--tmpfs"));
      assert.equal(recu[recu.indexOf("--tmpfs", recu.indexOf("--tmpfs") + 1) + 1], join(lieux.repertoireEtat, "worktrees"));
      assert.equal(recu[recu.lastIndexOf("--remount-ro") + 1], join(lieux.repertoireEtat, "worktrees"));
    }
    // Rien du `.git` du clone n'a été écrit ni copié dans l'état.
    assert.equal(existsSync(join(lieux.repertoireEtat, "vues-git")), false);
    assert.equal(readFileSync(join(git, "config"), "utf8"), "[core]\n\tbare = false\n");
  });

  test("la pass relit un dépôt à elle : du clone, ses seuls objets, et rien n'est inscriptible (#5219)", (t) => {
    const { lieux, env, racine } = machine(t);
    const cloison = configCloison(env, lieux);
    const relu = join(racine, "wt/review-1-github");
    mkdirSync(join(relu, ".git"), { recursive: true });
    const git = join(lieux.clone, ".git");
    mkdirSync(join(git, "objects"));

    const recu = demande(envelopper(cloison, { commande: "claude", args: [] }, { cwd: relu, depot: "lecture" }).args);
    // Pas de vue du `.git` du clone : un clone vide, ses objets, puis plus rien en écriture.
    assert.equal(recu.some((arg) => arg.includes("vues-git")) || paires(recu, "--bind").some((paire) => paire.includes(lieux.clone)), false);
    assert.ok(recu.indexOf("--tmpfs") >= 0 && recu.includes(lieux.clone));
    assert.ok(paires(recu, "--ro-bind").includes(`${join(git, "objects")} → ${join(git, "objects")}`));
    assert.ok(paires(recu, "--ro-bind").includes(`${relu} → ${relu}`));
    assert.equal(paires(recu, "--bind").includes(`${relu} → ${relu}`), false);
    assert.equal(recu.indexOf("--remount-ro") > recu.lastIndexOf(join(git, "objects")), true);
    assert.equal(recu[recu.indexOf("--remount-ro") + 1], lieux.clone);
    // Un cook qui écrit dans le sien, lui, garde la vue du clone.
    const cook = demande(envelopper(cloison, { commande: "claude", args: [] }, { cwd: relu, depot: "ecriture" }).args);
    assert.ok(paires(cook, "--bind").includes(`${relu} → ${relu}`));
  });

  test("la pass, dans un vrai bwrap, ne peut écrire ni dans son dépôt, ni dans le dossier du cook, ni dans le clone ; elle lit le commit jugé (#5219)", { skip: !(process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })()) }, (t) => {
    // Hors de /tmp, que la cloison rend en écriture : le dossier du cook est là où est le vrai, sous la racine en lecture seule.
    const racine = mkdtempSync(join(import.meta.dirname, "..", ".essai-"));
    t.after(() => rmSync(racine, { recursive: true, force: true }));
    const lieux = { repertoireEtat: join(racine, "etats/brigade"), clone: join(racine, "etats/brigade/depot") };
    const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env: ENV_ENFANT, encoding: "utf8", stdio: "pipe" }).trim();
    mkdirSync(lieux.clone, { recursive: true });
    sh(lieux.clone, "init", "-q", "-b", "main");
    writeFileSync(join(lieux.clone, "a.txt"), "juge\n");
    sh(lieux.clone, "add", "-A"); sh(lieux.clone, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "i");
    const cook = join(racine, "wt/1-github"), relu = join(racine, "wt/review-1-github");
    mkdirSync(cook, { recursive: true }); mkdirSync(relu, { recursive: true });
    sh(racine, "init", "-q", "-b", "main", relu);
    mkdirSync(join(relu, ".git/objects/info"), { recursive: true });
    writeFileSync(join(relu, ".git/objects/info/alternates"), join(lieux.clone, ".git/objects") + "\n");
    sh(relu, "update-ref", "refs/heads/main", sh(lieux.clone, "rev-parse", "HEAD"));
    sh(relu, "reset", "-q", "--hard", "main");
    const env = { BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap", BRIGADE_SANDBOX_HIDDEN: join(racine, "etats"), HOME: join(racine, "compte") };
    mkdirSync(env.HOME, { recursive: true });
    const lance = (script: string) => { const l = envelopper(configCloison(env, lieux), { commande: "/bin/sh", args: ["-c", script] }, { cwd: relu, depot: "lecture" }); return execFileSync(l.commande, l.args, { env: { ...process.env, HOME: env.HOME }, encoding: "utf8", stdio: "pipe" }); };
    assert.equal(lance(`git -C '${relu}' show HEAD:a.txt && ls -A '${lieux.clone}/.git'`).trim(), "juge\nobjects");
    for (const chemin of [join(relu, "x"), join(relu, ".git/x"), join(cook, "x"), join(lieux.clone, "x"), join(lieux.clone, ".git/hooks-x"), join(lieux.clone, ".git/objects/x")]) {
      assert.throws(() => lance(`echo 1 > '${chemin}'`), `a écrit ${chemin}`);
      assert.equal(existsSync(chemin), false);
    }
  });

  test("sous Linux, un cook ne lit ni ~/.ssh ni ~/.config/gh, et lit le reste du compte (#5261)", { skip: !(process.platform === "linux" && existsSync("/usr/bin/bwrap") && (() => { try { execFileSync("/usr/bin/bwrap", ["--ro-bind", "/", "/", "true"], { stdio: "ignore" }); return true; } catch { return false; } })()) }, (t) => {
    const racine = mkdtempSync(join(import.meta.dirname, "..", ".essai-"));
    t.after(() => rmSync(racine, { recursive: true, force: true }));
    const lieux = { repertoireEtat: join(racine, "etats/brigade"), clone: join(racine, "etats/brigade/depot") };
    const home = join(racine, "compte");
    mkdirSync(lieux.clone, { recursive: true });
    mkdirSync(join(home, ".ssh"), { recursive: true });
    mkdirSync(join(home, ".config/gh"), { recursive: true });
    mkdirSync(join(home, ".config/autre"), { recursive: true });
    writeFileSync(join(home, ".ssh/id_ed25519"), "cle\n");
    writeFileSync(join(home, ".config/gh/hosts.yml"), "jeton\n");
    writeFileSync(join(home, ".netrc"), "mot de passe\n");
    writeFileSync(join(home, ".config/autre/ok"), "ok\n");
    writeFileSync(join(home, ".gitconfig"), "[user]\n");
    const env = { BRIGADE_SANDBOX_BIN: "/usr/bin/bwrap", BRIGADE_SANDBOX_HIDDEN: join(racine, "etats"), HOME: home };
    const cwd = join(racine, "wt");
    mkdirSync(cwd);
    const lance = (script: string) => { const l = envelopper(configCloison(env, lieux), { commande: "/bin/sh", args: ["-c", script] }, { cwd, depot: null }); return execFileSync(l.commande, l.args, { env: { ...process.env, HOME: home }, encoding: "utf8", stdio: "pipe" }); };
    for (const interdit of [".ssh/id_ed25519", ".config/gh/hosts.yml", ".netrc"]) assert.throws(() => lance(`cat '${join(home, interdit)}'`), interdit);
    assert.equal(lance(`cat '${join(home, ".config/autre/ok")}' '${join(home, ".gitconfig")}'`), "ok\n[user]\n");
  });

  test("le manager et le superviseur relisent le clone lui-même, en lecture seule ; un juge n'en retrouve rien", (t) => {
    const { lieux, env } = machine(t);
    const cloison = configCloison(env, lieux);
    const relecture = demande(envelopper(cloison, { commande: "claude", args: [] }, { cwd: lieux.clone, depot: "lecture" }).args);
    assert.ok(paires(relecture, "--ro-bind").includes(`${lieux.clone} → ${lieux.clone}`));
    assert.equal(paires(relecture, "--bind").some((paire) => paire.includes(lieux.clone)), false);
    const jugement = demande(envelopper(cloison, { commande: "claude", args: [] }, { cwd: "/tmp", depot: null }).args);
    assert.equal(jugement.some((arg) => arg.startsWith(lieux.clone) || arg.includes("vues-git")), false);
  });
});
