// La préparation d'un dépôt par l'app (#2595, #4632) : un dépôt neuf, ouvert par l'app, se prépare pour Brigade sur
// le seul chemin GitHub. La session est une conversation, ouverte avec ses instructions (setup/setup.ts) ; ce qu'elle
// écrit, elle le fait écrire par le script que l'app pose à côté d'elles — c'est lui qu'on joue ici, par le chemin
// que les instructions posées nomment. Contre le vrai `git` (un `origin` nu, local) et une commande des gestes de la cuisine
// doublure (gestures/gestures.ts) qui note ce qu'on lui demande : le script ne parle à aucun service autrement.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { argumentsOfSetup } from "../../src/engine/claude.ts";
import { CATALOG_OF_LABELS, INSTRUCTIONS, OWN, SCRIPT, setTheSetup, setupInWords, START_OF_SETUP } from "../../src/setup/setup.ts";
import { WITHOUT_POSIX } from "../helpers/posix.ts";

const URL_OF_THE_PR = "https://github.com/benomite/calculus/pull/1";

function trial(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "brigade-setup-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    ...process.env,
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
    GESTURES_LOG: join(root, "gestures.log"),
    TMPDIR: root,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@t",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@t",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "commit.gpgsign",
    GIT_CONFIG_VALUE_0: "false",
  };
  const git = (...args: string[]) => execFileSync("git", args, { env, encoding: "utf8" });

  // La commande des gestes doublure : connecté, elle note chaque appel ; aucune livraison ouverte, elle en ouvre une.
  mkdirSync(join(root, "bin"));
  const gestures = join(root, "bin", "gestures.mjs");
  writeFileSync(gestures, `import { appendFileSync } from "node:fs";\nconst args = process.argv.slice(2);\nappendFileSync(process.env.GESTURES_LOG, args.join(" ") + "\\n");\nif (args[1] === "delivery" && args[2] === "open") console.log("opened #1 ${URL_OF_THE_PR}");\n`);

  // Un dépôt neuf : un commit sur `main`, poussé sur son `origin` — rien de Brigade.
  const origin = join(root, "origin.git");
  git("init", "-q", "--bare", "-b", "main", origin);
  const folder = join(root, "calculus");
  git("init", "-q", "-b", "main", folder);
  writeFileSync(join(folder, "README.md"), "# calculus\n");
  writeFileSync(join(folder, "CLAUDE.md"), "# calculus\n\nKeep it simple.\n");
  git("-C", folder, "add", ".");
  git("-C", folder, "commit", "-q", "-m", "x");
  git("-C", folder, "remote", "add", "origin", origin);
  git("-C", folder, "push", "-q", "-u", "origin", "main");

  // L'app ouvre la session : ses instructions sont posées à côté du fichier des projets.
  const setup = join(root, "config", "setup");
  const open = async () => void setTheSetup(setup, OWN, process.execPath, gestures);

  // Ce que la session joue : le script que les instructions posées nomment, depuis le dossier du projet.
  const initialize = (...args: string[]) => {
    const instructions = readFileSync(join(setup, INSTRUCTIONS), "utf8");
    const script = /bash "([^"]+)" --node/.exec(instructions)?.[1];
    assert.ok(script !== undefined && script.startsWith(setup), `the instructions name its script: ${script}`);
    return execFileSync("bash", [script, "--node", process.execPath, "--gestures", gestures, ...args], { cwd: folder, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  };
  const withProviders = (providers: Record<string, string>) => Object.assign(env, providers);
  const callsOfGestures = () => readFileSync(env.GESTURES_LOG, "utf8").trim().split("\n");
  return { git, origin, dossier: folder, ouvrir: open, initialiser: initialize, appelsDesGestes: callsOfGestures, setup, avecFournisseurs: withProviders };
}

test("un dépôt neuf ouvert par l'app se prépare par sa session : les labels posés, les bindings et les gates dans une PR, rien dans le dossier de l'utilisateur", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, dossier: folder, ouvrir: open, initialiser: initialize, appelsDesGestes: callsOfGestures, setup } = trial(t);
  await open();

  const output = initialize("--test", "true", "--install", "true", "--zones", "`src/`");

  assert.equal(output.trim().split("\n").at(-1), `pr ${URL_OF_THE_PR}`);
  // Les labels du catalogue passent par le ticket store, la PR par le code host : le script n'appelle aucun service lui-même.
  const calls = callsOfGestures();
  assert.ok(calls.includes(`. account status`));
  assert.ok(calls.includes(`. ticket ensure-labels ${join(setup, CATALOG_OF_LABELS)}`), calls.join("\n"));
  const opening = calls.find((a) => a.startsWith(". delivery open")) ?? "";
  assert.match(opening, /^\. delivery open --head brigade\/init --base main --title Set the repository up for Brigade --body Written by the Brigade app's repository setup: /);
  // Ni le commit ni la PR ne nomment une commande du plugin : la préparation est un geste de l'app (#4632).
  assert.doesNotMatch(opening, /\/brigade:/);
  // Le projet déclare ses deux services : GitHub pour les deux.
  assert.deepEqual(JSON.parse(git("--git-dir", origin, "show", "brigade/init:.brigade/kitchen.json")), { ticketStore: "github", codeHost: "github" });
  const message = git("--git-dir", origin, "log", "-1", "--format=%B", "brigade/init");
  assert.match(message, /written by the Brigade app's repository setup\./);
  assert.doesNotMatch(message, /\/brigade:/);

  // La branche poussée porte le bloc, après ce que `CLAUDE.md` disait déjà, et les deux scripts exécutables.
  const claudeMd = git("--git-dir", origin, "show", "brigade/init:CLAUDE.md");
  assert.match(claudeMd, /^# calculus\n\nKeep it simple\.\n\n## Équipe multi-agents \(plugin brigade\)\n/);
  assert.match(claudeMd, /^- \*\*Branche d'intégration\*\* : `main`$/m);
  assert.match(claudeMd, /^- \*\*Gates\*\* : `\.claude\/brigade\/gates\.sh <WT>`$/m);
  assert.match(claudeMd, /^- \*\*Setup worktree\*\* : `\.claude\/brigade\/worktree-setup\.sh <n> <WT>`$/m);
  assert.match(claudeMd, /^- \*\*Zones de fichiers\*\* : `src\/`$/m);
  assert.doesNotMatch(claudeMd, new RegExp(folder));
  const tree = git("--git-dir", origin, "ls-tree", "-r", "brigade/init", ".claude/brigade");
  assert.match(tree, /^100755 blob \S+\t\.claude\/brigade\/gates\.sh$/m);
  assert.match(tree, /^100755 blob \S+\t\.claude\/brigade\/worktree-setup\.sh$/m);
  assert.match(git("--git-dir", origin, "show", "brigade/init:.claude/brigade/gates.sh"), /\ntrue\n$/);
  // `main` n'a pas bougé : c'est l'utilisateur qui merge.
  assert.equal(git("--git-dir", origin, "rev-parse", "main"), git("-C", folder, "rev-parse", "main"));

  // Le dossier de l'utilisateur : même branche, rien de nouveau, aucun worktree laissé.
  assert.equal(git("-C", folder, "branch", "--show-current").trim(), "main");
  assert.equal(git("-C", folder, "status", "--porcelain"), "");
  assert.equal(git("-C", folder, "worktree", "list").trim().split("\n").length, 1);

  // Les gates écrites se jouent, vertes, dans un worktree de la branche.
  const trialOfGates = join(folder, "..", "essai-des-gates");
  git("-C", folder, "fetch", "-q", "origin", "brigade/init");
  git("-C", folder, "worktree", "add", "-q", trialOfGates, "origin/brigade/init");
  execFileSync(join(trialOfGates, ".claude", "brigade", "gates.sh"), [trialOfGates]);
});

test("un --install npm déclare le registre dans le réseau du projet : sans lui, la cloison coupe l'installation et les cooks n'ont ni jest ni tsc (#5483)", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, ouvrir: open, initialiser: initialize } = trial(t);
  await open();

  initialize("--test", "npm test", "--install", "npm ci");

  assert.equal((JSON.parse(git("--git-dir", origin, "show", "brigade/init:.brigade/tools.json")) as { tools: { hosts: string[] }[] }).tools.flatMap((tool) => tool.hosts).join(","), "registry.npmjs.org");
  assert.doesNotMatch(git("--git-dir", origin, "ls-tree", "-r", "--name-only", "brigade/init"), /brigade\/res/);
  assert.match(git("--git-dir", origin, "show", "brigade/init:.claude/brigade/worktree-setup.sh"), /npm ci/);
});

test("des outils déjà déclarés restent tels quels : la préparation n'y touche pas", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, dossier: folder, ouvrir: open, initialiser: initialize } = trial(t);
  await open();
  mkdirSync(join(folder, ".brigade"), { recursive: true });
  const declared = '{"tools":[{"name":"lint","command":"lint.sh","hosts":["example.org"]}]}\n';
  writeFileSync(join(folder, ".brigade", "tools.json"), declared);
  git("-C", folder, "add", ".");
  git("-C", folder, "commit", "-q", "-m", "tools");
  git("-C", folder, "push", "-q", "origin", "main");

  initialize("--test", "npm test", "--install", "npm ci");

  assert.equal(git("--git-dir", origin, "show", "brigade/init:.brigade/tools.json"), declared);
});

test("sans installation, la préparation ne déclare aucun hôte (#5483)", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, ouvrir: open, initialiser: initialize } = trial(t);
  await open();

  initialize("--test", "true");

  assert.doesNotMatch(git("--git-dir", origin, "ls-tree", "-r", "--name-only", "brigade/init"), /tools\.json/);
});

test("rejouée une fois la PR mergée, la préparation ne propose rien : la branche d'intégration porte déjà tout", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, dossier: folder, ouvrir: open, initialiser: initialize, appelsDesGestes: callsOfGestures } = trial(t);
  await open();
  initialize("--test", "true");
  git("--git-dir", origin, "update-ref", "refs/heads/main", "brigade/init");

  const output = initialize("--test", "true");

  assert.equal(output.trim(), "unchanged");
  assert.equal(callsOfGestures().filter((call) => call.startsWith(". delivery open")).length, 1);
  assert.equal(git("-C", folder, "worktree", "list").trim().split("\n").length, 1);
});

test("sans commande de test, la préparation n'écrit rien : une gate qui ne lance rien serait un faux vert", { skip: WITHOUT_POSIX }, async (t) => {
  const { origin, ouvrir: open, initialiser: initialize, git } = trial(t);
  await open();

  assert.throws(() => initialize(), (error: { status?: number; stderr?: string }) => error.status === 64 && /--test is required/.test(error.stderr ?? ""));
  assert.equal(git("--git-dir", origin, "branch", "--list", "brigade/init"), "");
});

test("approuver les écrans : design chef et ses dossiers s'écrivent dans .brigade/kitchen.json de la PR, les autres clés gardées (#5700)", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, dossier: folder, ouvrir: open, initialiser: initialize } = trial(t);
  await open();
  mkdirSync(join(folder, ".brigade"));
  writeFileSync(join(folder, ".brigade", "kitchen.json"), JSON.stringify({ risk: ["src/auth/"] }));
  git("-C", folder, "add", ".");
  git("-C", folder, "commit", "-q", "-m", "kitchen");
  git("-C", folder, "push", "-q", "origin", "main");

  initialize("--test", "true", "--design", "chef", "--screens", "src/pages/, src/components/");

  assert.deepEqual(JSON.parse(git("--git-dir", origin, "show", "brigade/init:.brigade/kitchen.json")), { risk: ["src/auth/"], ticketStore: "github", codeHost: "github", design: "chef", screens: ["src/pages/", "src/components/"] });
});

test("laisser la passe juger : design auto s'écrit sans écrans, et chef sans dossiers est refusé (#5700)", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, ouvrir: open, initialiser: initialize } = trial(t);
  await open();
  assert.throws(() => initialize("--test", "true", "--design", "chef"), /needs --screens/);
  assert.equal(git("--git-dir", origin, "branch", "--list", "brigade/init"), "");

  initialize("--test", "true", "--design", "auto");

  assert.deepEqual(JSON.parse(git("--git-dir", origin, "show", "brigade/init:.brigade/kitchen.json")), { ticketStore: "github", codeHost: "github", design: "auto" });
});

test("les instructions posées nomment le script par son chemin, en barres obliques — et aucune commande du plugin", { skip: WITHOUT_POSIX }, (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "brigade-setup-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "setup");

  const path = setTheSetup(folder);

  assert.equal(path, join(folder, INSTRUCTIONS));
  const instructions = readFileSync(path, "utf8");
  assert.ok(instructions.includes(`bash "${join(folder, SCRIPT)}" --node `));
  assert.doesNotMatch(instructions, /\bgh\b/, "the instructions name no provider command");
  assert.doesNotMatch(instructions, /@[A-Z_]+@/);
  assert.doesNotMatch(instructions, /\/brigade:/);
  // Un prompt système, pas une commande : aucun en-tête de commande de Claude Code.
  assert.doesNotMatch(instructions, /^---/);
  // Le script, exécutable, et son catalogue, à côté des instructions.
  assert.equal(readFileSync(join(folder, SCRIPT), "utf8"), readFileSync(join(OWN, SCRIPT), "utf8"));
  assert.equal(statSync(join(folder, SCRIPT)).mode & 0o755, 0o755);
  assert.equal(readFileSync(join(folder, CATALOG_OF_LABELS), "utf8"), readFileSync(join(OWN, CATALOG_OF_LABELS), "utf8"));
  // Reposée telle quelle, rien ne change.
  assert.equal(setTheSetup(folder), path);
  assert.equal(readFileSync(path, "utf8"), instructions);
});

test("la session s'ouvre avec les instructions dans son prompt système et un premier message d'une ligne, sans commande", () => {
  assert.deepEqual(argumentsOfSetup("/config/setup/instructions.md", START_OF_SETUP), ["--append-system-prompt-file", "/config/setup/instructions.md", START_OF_SETUP]);
  // Sous Windows, un `claude.cmd` ne reçoit aucun argument sur plusieurs lignes ; et rien n'y est une commande à taper.
  assert.doesNotMatch(START_OF_SETUP, /[\r\n]/);
  assert.doesNotMatch(START_OF_SETUP, /^\/|brigade:/);
  // Un second qui tourne déjà reçoit une demande d'une ligne qui nomme ses instructions.
  assert.equal(setupInWords("/config/setup/instructions.md"), "Set this repository up for Brigade: read /config/setup/instructions.md and follow it.");
});

test("un projet mixte déclare ses deux fournisseurs dans la PR : les tickets sur GitLab, le code sur GitHub, chacun gardé au rejeu (#5773)", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, ouvrir: open, initialiser: initialize, avecFournisseurs } = trial(t);
  await open();
  avecFournisseurs({ BRIGADE_TICKET_STORE: "gitlab", BRIGADE_CODE_HOST: "github" });

  const output = initialize("--test", "true");

  assert.equal(output.trim().split("\n").at(-1), `pr ${URL_OF_THE_PR}`);
  assert.deepEqual(JSON.parse(git("--git-dir", origin, "show", "brigade/init:.brigade/kitchen.json")), { ticketStore: "gitlab", codeHost: "github" });
});

test("le script prend les services du projet par ses options : GitLab des deux côtés se déclare, sans variable d'environnement (#5774)", { skip: WITHOUT_POSIX }, async (t) => {
  const { git, origin, ouvrir: open, initialiser: initialize } = trial(t);
  await open();

  const output = initialize("--test", "true", "--ticket-store", "gitlab", "--code-host", "gitlab", "--tickets-repository", "chef/palais");

  assert.equal(output.trim().split("\n").at(-1), `pr ${URL_OF_THE_PR}`);
  assert.deepEqual(JSON.parse(git("--git-dir", origin, "show", "brigade/init:.brigade/kitchen.json")), { ticketStore: "gitlab", codeHost: "gitlab" });
  assert.throws(() => initialize("--test", "true", "--code-host", "notion"), /--code-host is github or gitlab/);
});

test("les instructions d'un projet GitLab nomment ses services ; celles d'un projet GitHub sont celles de toujours (#5774)", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "brigade-setup-5774-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const github = setTheSetup(root, OWN, "node", "/app/gestures.ts", { nom: "parade" });
  assert.equal(github, join(root, INSTRUCTIONS));
  assert.doesNotMatch(readFileSync(github, "utf8"), /--ticket-store|--code-host|@SERVICES@/);
  const mixed = setTheSetup(root, OWN, "node", "/app/gestures.ts", { nom: "palais", tickets: "gitlab", ticketsDepot: "chef/palais" });
  assert.equal(mixed, join(root, "instructions-palais.md"));
  assert.match(readFileSync(mixed, "utf8"), /--screens "<dossiers des écrans>" --ticket-store gitlab --code-host github --tickets-repository "chef\/palais"\n/);
  const gitlab = readFileSync(setTheSetup(root, OWN, "node", "/app/gestures.ts", { nom: "cantine", tickets: "gitlab", code: "gitlab" }), "utf8");
  assert.match(gitlab, / --ticket-store gitlab --code-host gitlab\n/);
  assert.doesNotMatch(gitlab, /--tickets-repository/);
});
