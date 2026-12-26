// L'app : une fenêtre, et le process qui tient les terminaux, la veille des box et le suivi du fichier des projets.
import { watchTheSeconds } from "./second/relay.ts";
import { channelOf, readState, writeState } from "./second/conversation.ts";
import { passFirstRun } from "./second/first-run.ts";
import { appendFile } from "node:fs/promises";
import { homedir, hostname, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { menuOfTheApp } from "./help-community.ts";
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, type MenuItemConstructorOptions } from "electron";
import { setTheIconOfDock } from "./icon-of-dock.ts";
import { holdMenuBar, type Entry } from "./menu-bar.ts";
import { createTheIcon, ICON_OF_THE_BAR } from "./tray/icon.ts";
import { lineOfBackground } from "./tray/line.ts";
import { stateOfTheStation } from "./tray-background/tray-background.ts";
import { run, keepTheIcon, stationOfBackgroundInstalled } from "./tray-background/system.ts";
import { holdHome, type Home } from "./home.ts";
import { dropTheVue } from "./second/vue-of-project.ts";
import { putAside } from "./awaiting.ts";
import { forTheBar } from "./bar.ts";
import { repositoriesOfGh } from "./account/shared-list/repositories-gh.ts";
import { followTheList, withoutSharedBeforeFirst } from "./shared-list/follow.ts";
import { lineOfTheRefusal, closerSaid } from "./station-refusal.ts";
import { execFile } from "node:child_process";
import { openCardConversations } from "./card-conversations.ts";
import { CODEX, engineOfSettings } from "./engine/index.ts";
import { sessionOfCodex } from "../../runtime/src/shared/engine/codex-session.ts";
import { askAtSecond, noteOfTheQuestion } from "./discussion.ts";
import { noteOfTheHandover, passAtSecond } from "./handover-second.ts";
import { discussionOfGitHub } from "./card-github.ts";
import { pathConfiguration, EXAMPLE, type Project } from "./config.ts";
import { quietUntil, withoutLateWhenQuiet } from "./first-launch-quiet.ts";
import { readTheAgents } from "./team-of-the-box.ts";
import { writeInTheProject, readInTheProject } from "./vue/card-project/card-project-folder.ts";
import { choice, whole, PALETTE, ROLES } from "./colors.ts";
import { sharedList, READ_EVERY_MS } from "./shared-list/gist.ts";
import { transportOfGh } from "./account/shared-list/transport-gh.ts";
import { lookSync, type OfTheBar } from "./shared-list/look-sync.ts";
import { COMMAND, holdFacts, type Drawable } from "./facts.ts";
import { holdTheColumns } from "./columns-emptied.ts";
import { clientGitHub, byFetch } from "./account/board/client.ts";
import { clientGitLab, tokenOfGlab } from "./account/board/client-gitlab.ts";
import { providerOf } from "./ticket-store/provider.ts";
import { withTheDirectionQuestion, messageToSecond } from "./board/direction-card.ts";
import { withWhatAwaitingTheChef } from "./board/wait-of-chef.ts";
import { readConditional, type MemoryOfReads } from "./board/rail-github.ts";
import { shareOfCardsAssigned, holdTheLogin } from "./vue/cards-assigned/cards-assigned.ts";
import { tokenOfGh } from "./account/board/token-gh.ts";
import { holdTheMigration } from "./shared-list/migration.ts";
import { readTheProjectsOfAccount } from "./account/read-github-phone.ts";
import { keptReadsInFile } from "./board/kept-reads.ts";
import { readingUnderBudget, holdTheBudgetGitHub } from "./budget-github.ts";
import { holdTheQuotaGitHub, withTheQuota } from "./quota-github.ts";
import { holdTheDetailsGitHub, type CardKey } from "./details-github.ts";
import { holdTheGreenOfMain } from "./main-green-github.ts"; import { holdTheReviewImages } from "./review-images-github.ts";
import { RELEASES_URL } from "./update/android.ts";
import { FRESHNESS_MAX_OF_A_READ_MS } from "./vue/served/freshness.ts";
import { readTheBoardOfRepository, type ReadOfBoardOfRepository } from "./board/read.ts";
import { pageOfFacts } from "./read-only.ts";
import { openStandbyOfBoard, holdReadsOfBoard } from "./board/rail.ts";
import { WITHOUT_DONE } from "./actions-github.ts";
import { requestOf, requestOnTheTicket, noteOfTheRequest } from "./request.ts";
import { actionsOfCard } from "./card-actions.ts";
import { clientOfThePriority, sendByFetch } from "./priority.ts";
import { readTheKitchenSettingsOfProject, shownKitchenSettings } from "../../runtime/src/shared/kitchen-settings-of-project.ts";
import { githubHost } from "./code-host/github.ts";
import { codeHostOfFolder, gitlabClient, hostOfAnswers, hostOfBoard } from "./code-host/of-project.ts";
import { changeTheSetting } from "./kitchen-settings-change.ts";
import { changeTheKnowledge, readTheKnowledgeOfProject } from "./vue/know-how/know-how-github.ts";
import { answerOnGithub } from "./board-actions/answer-github.ts";
import { readDesign } from "./design-review/read-review.ts";
import { dismissLook, remarkOnLook } from "./board-actions/look-github.ts";
import { answerDesign } from "./design-review/answer-design.ts";
import { repositoryOfTheOrigin, readClone } from "./addition.ts";
import { readTheAccountGitHub, holdConnectionGitHub, signInToGitHub } from "./account/connection-github.ts";
import { pathOf, locationsOf, readPathOfShell } from "./locations.ts";
import { searchOneUpdate, workstationOf, type Opinion as OpinionOfVersion } from "./update/opinion.ts";
import { holdUpdate } from "./update/state.ts";
import { fluxOf, formatOf } from "./update/flux.ts";
import { installerOfWorkstation } from "./update/installation.ts";
import { machineChosen, machinesOf } from "./machines.ts";
import { HEADINGS } from "./tabs.ts";
import { repositoriesOfChef, readOneRepository } from "./account/projects/github.ts";
import { projectsOfChefOnGitLab, readOneProjectOnGitLab } from "./account/projects/repositories-gitlab.ts";
import { servicesOf, usesGitLab } from "./projects/services.ts";
import { writeSettingsOfTheStation, readSettingsOfTheStation as readTheSettingsOfStation, shownSettings, lacksOfEngine, rejectsWhatLacks, type Change } from "./settings-of-the-station.ts";
import { EFFORTS, MODELS, holdProjects, type FoldersOfTheStation } from "./projects/projects.ts";
import { holdKitchensHere } from "./workstation/kitchen-here.ts";
import { isOneMac, nameOfWorkstation, persistentOn, shellOfWorkstation } from "./platform.ts";
import { roleOf } from "./workstation/role.ts";
import { whatProvidesThisComputer } from "./stations/provides.ts";
import { holdTheStationOfBackground } from "./station-background/attached.ts";
import { HOST, launchTheBackground } from "./station-background/background.ts";
import type { Registration } from "./station-background/registration.ts";
import { explainOnce } from "./station-background/notice.ts";
import { lineOfTheOlderKitchen, openTheStation } from "./station-background/replacement.ts";
import { versionOfRuntime } from "./station-process/supervisor.ts";
import { openPty } from "./pty.ts";
import { localGist } from "./stations/local-gist.ts";
import { createTheDemo } from "./account/demo/demo.ts";
import { lendTheSignInToGit, lendTheGitLabSignInToGit } from "./account/git-sign-in.ts";
import { restartTheHostWithTheToken } from "./station-background/gitlab-token.ts";
import { holdConnectionGitLab, readTheAccountGitLab, tokenForTheStation, markGitLabSignIn, hasGitLabSignIn, withTheGitLabToken } from "./account/connection-gitlab.ts";
import { followTheDemo, mergeTheDemo, startTheDemo } from "./demo/follow.ts";
import { recordFollowed, recordPrerequisites, recorderOfTimes } from "./newcomer-times.ts";
import { claudeOf, connectionOfTheSession, openOfAStation } from "./first-launch.ts";
import { openTheLocalCopy, sessionOfClaude } from "./account/local-copy.ts";
import { ticketStoreOfFolder } from "./second/card/store.ts";
import { checkThePrerequisites, holdLoginOfClaude, PAGES_OF_PREREQUISITES, refusalWithoutGlab } from "./prerequisites.ts";
import { probesOfThisMachine, serveHere } from "./serve-here.ts";
import { titleOf } from "./question.ts";
import { openTurns } from "./input.ts";
import { holdRemovals } from "./removal.ts";
import { FOLDER as FOLDER_OF_SETUP, setTheSetup } from "./setup/setup.ts";
import { memoriesInFile } from "./memories.ts";
import { githubOfStations } from "./account/stations/github.ts";
import { holdStations, type SeenOfStations } from "./stations/stations.ts";
import { versionsInFile } from "./stations/versions.ts";
import { followConfiguration } from "./tracking.ts";
import { openTerminals } from "./terminals.ts";

// Où sont le runtime, son `node` et le clone de l'app : dans le dépôt, ou le paquet installé (locations.ts). Installée, l'app prend le PATH du shell de connexion du chef : ouverte depuis le Finder, elle n'a que celui du système.
const locations = locationsOf({ ressources: process.resourcesPath, src: import.meta.dirname, env: process.env });
const platform = process.platform;
const shellHere = shellOfWorkstation(platform, process.env);
const path = pathOf({ emplacements: locations, env: process.env, maison: homedir(), plateforme: platform, duShell: () => (platform === "win32" ? undefined : readPathOfShell(shellHere.commande, 10_000)) });
if (path !== undefined) process.env.PATH = path;

// Ce qu'est l'app sur cette machine (workstation/role.ts) : une station sur un ordinateur, ou un poste sur un téléphone — il pilote, rien n'y cuit.
const role = roleOf({ plateforme: platform, runtime: locations.runtime, env: process.env });
// Le répertoire de la station de cet ordinateur : `station/`, à côté du fichier des projets.
const rootOfTheStation = process.env.BRIGADE_STATION_DIR || join(dirname(pathConfiguration()), "station");
// Where the engine and fallback engine of the station are set: the kitchen reads this file at each agent it starts.
const fileOfSettingsOfTheStation = process.env.BRIGADE_STATION_SETTINGS || join(dirname(pathConfiguration()), "station-reglages.json");
process.env.BRIGADE_STATION_SETTINGS = fileOfSettingsOfTheStation;
// L'icône de la barre des menus ne se pose qu'une fois l'app prête : avant, Electron n'en crée pas
let barReady = false;
// Où cuit chaque projet (workstation/kitchen-here.ts) : celui que la station de cet ordinateur sert se lit ici, les autres du tableau de leur cuisine sur GitHub. Relu à chaque lecture : une cuisine qui change de place est lue à la nouvelle aussitôt.
const kitchens = holdKitchensHere({
  locale: role.role === "station" ? { node: locations.node, runtime: locations.runtime, racine: rootOfTheStation, env: process.env } : undefined,
  surChangement: () => {
    tell("configuration", shownEntry(), []);
    tellTheHome(home.relire());
    setTheMenuBar();
  },
});
const readable = (_project: Project) => true;
let window: BrowserWindow | undefined;
const tell = (channel: string, ...facts: unknown[]) => {
  if (window !== undefined && !window.isDestroyed()) window.webContents.send(channel, ...facts);
};
// The background line (notice.ts), kept until a window has displayed it and said so; the mark is written only then.
let backgroundNotice: { title: string; body: string; seen: (shown: boolean) => void } | undefined;
const showTheBackgroundNotice = (title: string, body: string) =>
  new Promise<boolean>((seen) => {
    backgroundNotice = { title, body, seen };
    tell("avisDeFond", { title, body });
  });
const opens = (url: string | undefined) => (url === undefined ? Promise.resolve(false) : shell.openExternal(url).then(() => true, () => false));

// Lancée depuis le dépôt, l'app ne regarde rien : son clone la met à jour. Ses téléchargements vivent sous `mise-a-jour/`, sur Mac comme sous Windows. `quitForUpdate` : l'app se ferme pour s'installer, sans arrêter la station ni ses cooks (update-background/survival.ts).
let quitForUpdate = false;
// The time of each step of the newcomer path, next to the projects file (newcomer-times.ts).
const recordStep = recorderOfTimes(join(dirname(pathConfiguration()), "newcomer-times.jsonl"));
recordStep("first-opening");
const folderOfUpdate = join(dirname(pathConfiguration()), "mise-a-jour");
// Read before the projects file is created below: the first minutes of a fresh install show no update banner nor "not up to date".
const quietOfFirstLaunch = quietUntil({ record: join(dirname(pathConfiguration()), "first-launch.json"), projectsFile: pathConfiguration(), now: Date.now() });
const installer = installerOfWorkstation({ plateforme: platform, ressources: process.resourcesPath, executable: process.execPath, pid: process.pid, dossier: folderOfUpdate });
// Les deux vérifications ensemble lisent l'API de GitHub au plus trois fois par quart d'heure, loin de ses 60 lectures par heure.
const CADENCE_OF_VERSIONS_MS = 15 * 60 * 1000;
const update = holdUpdate({
  version: app.getVersion(),
  cadenceMs: CADENCE_OF_VERSIONS_MS,
  inactive: locations.facon === "installee" ? undefined : "launched from the repository, it updates through its clone",
  flux: fluxOf(process.env.BRIGADE_APP_MISE_A_JOUR_SOURCE, formatOf(platform)),
  dossier: folderOfUpdate,
  installable: installer.installable,
  installer: installer.installer,
  quitter: () => {
    quitForUpdate = true;
    app.quit();
  },
  surEtat: (state) => tell("miseAJour", state),
});
const installedAtLaunch = update.auLancement();
// La ligne d'une version plus haute (update/opinion.ts), sur l'app installée seulement : relue tous les quarts d'heure, et une lecture muette ne la retire pas.
const workstationOfTheOpinion = locations.facon === "installee" ? workstationOf(platform) : undefined;
let opinionOfVersion: Promise<OpinionOfVersion | undefined> = Promise.resolve(undefined);
const checkTheVersion = () => {
  if (workstationOfTheOpinion === undefined) return;
  const previous = opinionOfVersion;
  opinionOfVersion = searchOneUpdate({ version: app.getVersion(), poste: workstationOfTheOpinion }).then(async (opinion) => opinion ?? (await previous));
  void opinionOfVersion.then((opinion) => tell("avisDeVersion", opinion));
};
let verificationsOfVersion: ReturnType<typeof setInterval> | undefined;

// Les tours de chaque second (input.ts), d'après lesquels un geste direct part ; les shells persistants (memories.ts), rattachés à
// leur session quand l'app rouvre.
const engineOfTheStation = () => engineOfSettings(fileOfSettingsOfTheStation), onCodex = () => engineOfTheStation() === CODEX;
const turns = openTurns();
const terminals = openTerminals({
  ouvrirPty: openPty,
  tours: turns.de,
  planDuSecond: (folder, args) => (passFirstRun(process.env, homedir()), { state: "ready", launch: engineOfTheStation().launchOfSecond(folder, args), missing: [], tools: [] }),
  souvenirs: memoriesInFile(join(dirname(pathConfiguration()), "shells.json")),
  node: locations.node,
  // La session qui prépare un dépôt : ses instructions, posées à côté du fichier des projets (setup/setup.ts).
  preparation: (project) => setTheSetup(join(dirname(pathConfiguration()), FOLDER_OF_SETUP), undefined, locations.node, undefined, project),
  // La file que le second lit à son ouverture vient de GitHub seul, par le `gh` du poste (second/file.ts).
  gh: process.env.BRIGADE_GH_BIN || "gh",
  claude: engineOfTheStation().engineBinary(), moteur: engineOfTheStation,
  shell: shellHere.commande,
  argsDuShell: shellHere.args,
  persistantIci: persistentOn(platform),
  surSortie: (id, data) => tell("sortie", id, data),
  surEtat: (terminal) => tell("etat", terminal),
});

// Les conversations des cartes avec leur second (card-conversations.ts) : en mémoire, un `claude -p` par message, dans le dossier du projet.
const cardConversations = openCardConversations({
  claude: engineOfTheStation().engineBinary(), moteur: engineOfTheStation,
  node: locations.node,
  // A GitLab card's second reads and writes through `glab`: checked at the card's turn, with the install page or the sign-in line.
  avant: (card) => (card.ticketStore === "gitlab" ? refusalWithoutGlab(process.env.BRIGADE_GLAB_BIN || "glab", process.env) : Promise.resolve(undefined)),
  run: (command, args, folder) =>
    new Promise((resolve) =>
      execFile(command, args, { cwd: folder, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === "number" ? error.code : null;
        resolve({ code, sortie: `${stdout}\n${stderr}`, ...(code === null && error !== null ? { erreur: error.message } : {}) });
      }),
    ),
  surChangement: (project, ticket) => tell("conversationDeCarte", project, ticket, cardConversations.lire(project, ticket)),
});

// Le rail d'un projet — colonnes, cartes, file TODO, état de la cuisine, bande — se lit des issues, labels et PR de son dépôt (board/read.ts), avec le jeton du `gh` du poste. Les veilles partagent une lecture par projet, reprise tant qu'elle a moins d'une minute. Le dépôt est son `depot`, ou celui de l'`origin` de son dossier.
const callGitHub = clientGitHub({ jeton: tokenOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 10_000 }), envoyer: byFetch() });
// The computer's gitlab.com access, for a project whose tickets are on GitLab (board/client-gitlab.ts): its token is the one of `glab`. GitLab has no hourly budget the app holds back for.
const tokenOfGitLab = tokenOfGlab({ glab: process.env.BRIGADE_GLAB_BIN || "glab", delaiMs: 10_000 });
const callGitLab = clientGitLab({ jeton: tokenOfGitLab, envoyer: byFetch() });
// A project whose `codeHost` is GitLab has its deliveries, pipelines and settings on gitlab.com (code-host/), by the same token.
const gitlab = gitlabClient({ token: tokenOfGitLab });
const hostOfProject = (project: Project, repository: string) => hostOfAnswers(codeHostOfFolder(project.dossier), repository, { lire: clientOfLabels.lire, ecrire: clientOfLabels.ecrire }, gitlab);
const repositoryOfProject = async (project: Project) => project.depot ?? (await repositoryOfTheOrigin(process.env.BRIGADE_GIT_BIN || "git", project.dossier)) ?? project.nom;
// Le kanban et TODO (board/kitchen-board.ts, board/wait-of-chef.ts) : lectures conditionnelles, dont un 304 ne coûte rien.
const memoriesOfRail = new Map<string, MemoryOfReads>();
const memoryOfRail = (repository: string): MemoryOfReads => memoriesOfRail.get(repository) ?? memoriesOfRail.set(repository, new Map()).get(repository)!;
// Le compte GitHub de cet ordinateur : les cartes de TODO qui attendent un autre humain se replient sous « Awaiting others ».
const accountConnected = holdTheLogin(() => readTheAccountGitHub({ gh: process.env.BRIGADE_GH_BIN || "gh", env: process.env }));
// Un rail inchangé est un 304 que GitHub ne compte pas (budget-github.ts) ; toutes les lectures s'arrêtent quand GitHub dit le budget presque épuisé ou refuse pour dépassement, jusqu'à l'heure où il se remplit.
const budgetGitHub = holdTheBudgetGitHub();
const callUnderBudget = budgetGitHub.appeler(callGitHub);
// A message waiting in the project's conversation channel is answered by the computer's second when it is open (second/relay.ts).
watchTheSeconds({
  opened: () => terminals.secondsOuverts(),
  channelOf: (second) => channelOf({ gh: process.env.BRIGADE_GH_BIN || "gh", target: second.cible, folder: second.dossier, quotaPause: () => budgetGitHub.enPauseJusqua() !== null }),
  free: (project) => terminals.secondLibre(project),
  write: (project, text) => terminals.ecrireMessage(project, text),
  state: { get: (project) => readState(project), set: (project, state) => writeState(project, state) },
});
// Le quota du compte, pour la jauge de l'onglet Stations : lu par `/rate_limit`, hors du budget — GitHub ne le compte pas, et la pause ne le retient pas.
const quotaOfAccount = holdTheQuotaGitHub({ appeler: callGitHub });
// What a ticket's sheet reads when it opens (details-github.ts): kept until the board's key for the ticket changes, nothing during a pause.
const detailsOfSheet = holdTheDetailsGitHub({ appeler: callUnderBudget, enPause: () => (budgetGitHub.enPauseJusqua() === null ? null : budgetGitHub.raison()) });
ipcMain.handle("lireDetailsDeFiche", async (_, name: unknown, ticket: unknown, pr: unknown, card: unknown) => {
  const aims = knownOne(name);
  const key = typeof card === "object" && card !== null && typeof (card as { key?: unknown }).key === "string" ? (card as CardKey) : { key: "" };
  return aims === undefined || typeof ticket !== "number" ? { sans: "not read: the sheet names no ticket of an open project" } : detailsOfSheet.lire(await repositoryOfProject(aims), ticket, typeof pr === "number" ? pr : null, key);
});
const readTheBoard = async (project: Project): Promise<ReadOfBoardOfRepository> => {
  const repository = await repositoryOfProject(project);
  nameOfHostByRepository.set(repository, codeHostOfFolder(project.dossier));
  const [readOne, quota, green, images] = await Promise.all([readTheBoardUnderBudget(project, repository), quotaOfAccount.lire(), greenOfMain.lire(repository, project.nom === nameOfOpen, project.base), imagesOfReviews(repository, project.nom === nameOfOpen, providerOf(project.tickets))]);
  const withQuota = withTheQuota(readOne.lu ? await withTheDirectionQuestion(readOne, { secondOuvert: terminals.secondOuvert(project.nom), lire: (path) => hostOfProject(project, repository).file(path, project.base ?? null) }).catch(() => readOne) : readOne, quota);
  return withQuota.lu ? { ...withQuota, ...(green === undefined ? {} : { mainVerte: green }), ...(images ? { imagesDesRevues: images } : {}) } : withQuota;
};
// Main est vert ? (main-green-github.ts) : lu seulement pour le projet ouvert, celui que la vue regarde seul.
const nameOfHostByRepository = new Map<string, ReturnType<typeof codeHostOfFolder>>();
const readOfGreen = readConditional(callUnderBudget, new Map());
const greenOfMain = holdTheGreenOfMain({ appeler: readOfGreen, hoteDe: (repository) => hostOfAnswers(nameOfHostByRepository.get(repository) ?? "github", repository, { lire: readOfGreen }, gitlab) });
const imagesOfReviews = holdTheReviewImages({ appeler: callUnderBudget }); // the share of the day's reviews that came with images (review-images-github.ts)
let nameOfOpen: unknown = null;
const readTheBoardOfGitLab = async (project: Project, repository: string): Promise<ReadOfBoardOfRepository> => {
  const host = hostOfBoard(codeHostOfFolder(project.dossier), repository, gitlab);
  const readOne = await readTheBoardOfRepository({ depot: repository, appeler: callGitLab, memoire: memoryOfRail(repository), provider: "gitlab", ...(host === undefined ? {} : { hote: host }) });
  return withWhatAwaitingTheChef(readOne, readConditional(callGitLab, memoryOfRail(repository)), undefined, "gitlab");
};
const readTheBoardUnderBudget = (project: Project, repository: string): Promise<ReadOfBoardOfRepository> => {
  if (project.tickets === "gitlab") return readTheBoardOfGitLab(project, repository);
  return readingUnderBudget({
    budget: budgetGitHub,
    depot: repository,
    dernier: () => boards.dernier(project.nom),
    lire: async () => {
      const host = hostOfBoard(codeHostOfFolder(project.dossier), repository, gitlab);
      const readOne = await readTheBoardOfRepository({ depot: repository, appeler: callUnderBudget, memoire: memoryOfRail(repository), ...(host === undefined ? {} : { hote: host }) });
      const call = readConditional(callUnderBudget, memoryOfRail(repository));
      return withWhatAwaitingTheChef(readOne, call, shareOfCardsAssigned({ appeler: call, depot: repository, login: accountConnected.login }));
    },
  });
};
const boards = holdReadsOfBoard<Project>({ lire: readTheBoard, fraicheurMs: FRESHNESS_MAX_OF_A_READ_MS, garde: keptReadsInFile(join(dirname(pathConfiguration()), "rails-lus.json")) });

// Seul ce qui est affiché est lu — un projet, ou chacun dans « Tous les projets » — toutes les cinq secondes. Ce qui attend le chef en est mis à part ici, avant la vue.
const standby = openStandbyOfBoard({
  lire: boards.lire,
  surLecture: (reading) => {
    const shownOne = putAside(reading);
    const redraws = facts.attendre(shownOne);
    if (redraws !== undefined) tellTheFacts(redraws);
    tellTheHome(home.status(shownOne));
  },
});
// Ce qui se dessine (pastille, carte, rail, bannière d'arrêt) a sa veille, qui lit tous les projets : la barre est toujours affichée. Les questions du manager que le chef a répondues (answered.ts) quittent TODO pour WAITING sans attendre le manager.
const facts = holdFacts();
// Chaque colonne du rail qui passe de cartes à aucune est dite (columns-emptied.ts) : sur la sortie d'erreur et dans `rail-columns.log`, à côté du fichier des projets.
const logOfColumns = join(dirname(pathConfiguration()), "rail-columns.log");
const columnsOfRail = holdTheColumns((line) => {
  console.error(line);
  appendFile(logOfColumns, `${new Date().toISOString()} ${line}\n`).catch(() => {});
});
function tellTheFacts(receivedOne: Drawable): void {
  columnsOfRail.voir(receivedOne);
  if ("tableau" in receivedOne) dropTheVue(receivedOne.projet, receivedOne.tableau);
  tell("faits", receivedOne);
}
// L'accueil (home.ts) : une ligne par projet, une par station, et la ligne de santé.
const home = holdHome({ projets: () => projects().map((project) => ({ nom: project.nom })) });
function tellTheHome(seenOne: Home | undefined): void {
  if (seenOne !== undefined) tell("accueil", seenOne);
}
function bringBack(): boolean {
  if (window === undefined || window.isDestroyed()) return false;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  app.focus({ steal: true });
  return true;
}
// L'état de la cuisine hors de la fenêtre (menu-bar.ts) : une icône dans la barre des menus du Mac (« 3 cooking · 1 for you ») ou la zone de notification de Windows (nombre de questions). Son menu liste les questions, une question cliquée ramène la fenêtre sur sa carte ; le chef la retire dans Settings. Avec la station de fond installée, l'icône est tenue à côté d'elle (tray-background/) : l'app ne pose pas la sienne.
const iconAtBackground = locations.facon === "installee" && stationOfBackgroundInstalled({ plateforme: platform, maison: homedir(), localAppData: process.env.LOCALAPPDATA });
function entryOfMenu(entry: Entry): MenuItemConstructorOptions {
  switch (entry.genre) {
    case "separateur":
      return { type: "separator" };
    case "texte":
      return { label: entry.libelle, enabled: false };
    case "carte":
      return { label: entry.libelle, click: () => void (bringBack() && tell("ouvrirCarte", entry.projet, entry.ticket)) };
    case "projet":
      return { label: entry.libelle, click: () => void (bringBack() && tell("ouvrirProjet", entry.projet)) };
    case "app":
      return { label: entry.libelle, click: () => void bringBack() };
  }
}
const menuBar = holdMenuBar({
  ligne: (projects) => lineOfBackground(projects, stateOfTheStation(projects)),
  creer: () => {
    const image = nativeImage.createFromPath(ICON_OF_THE_BAR);
    if (image.isEmpty()) throw new Error(`its icon could not be read: ${ICON_OF_THE_BAR}`);
    const icon = createTheIcon(image, platform);
    return {
      poser: (line, questions) => icon.ligne(image, { infobulle: "brigade", ligne: line, questions }),
      menu: (entries) => icon.menu(entries.map(entryOfMenu)),
      retirer: () => icon.retirer(),
    };
  },
});
// Ce qui empêche l'icône de fond de se montrer, que Settings dit : relu toutes les minutes, et l'agent relancé s'il est tombé. Vide quand elle tourne, ou que le chef l'a retirée.
let iconOfBackgroundRefused = "";
async function keepTheIconOfBackground(): Promise<void> {
  if (!iconAtBackground || tracking.configuration().barreDeMenus === false) {
    iconOfBackgroundRefused = "";
    return;
  }
  iconOfBackgroundRefused = (await keepTheIcon({ plateforme: platform, maison: homedir(), localAppData: process.env.LOCALAPPDATA, uid: userInfo().uid, binaire: process.execPath, executer: run }).catch((error: unknown) => `the menu bar icon could not be checked: ${error instanceof Error ? error.message : String(error)}`)) ?? "";
}
ipcMain.handle("iconeDeFond", async () => {
  await keepTheIconOfBackground();
  return iconOfBackgroundRefused;
});
function setTheMenuBar(): void {
  if (!barReady) return;
  menuBar.poser(tracking.configuration().barreDeMenus !== false && !iconAtBackground, projects().filter(readable).map(({ nom: name }) => ({ nom: name, faits: facts.dernier(name)?.faits })));
}
const factsWatch = openStandbyOfBoard({
  lire: boards.lire,
  intervalleMs: 30_000,
  surLecture: (reading) => {
    tellTheFacts(facts.recevoir(reading));
    tellTheHome(home.faits(reading));
    setTheMenuBar();
  },
});

// La veille de `status` change de projets : le bloc `attend` de ceux qu'elle ne lit plus est lâché, et leur rail redessiné sans lui.
function look(seenOnes: Parameters<typeof standby.regarder>[0], commands: readonly string[], request: number): void {
  standby.regarder(seenOnes, commands, request);
  for (const redraws of facts.veiller(seenOnes.map(({ nom: name }) => name))) tellTheFacts(redraws);
  tellTheHome(home.veiller(seenOnes.map(({ nom: name }) => name)));
}

// Retirer un projet de l'app (removal.ts) : n'écrit que le fichier des projets — rien ne part vers sa station.
const removals = holdRemovals({
  chemin: pathConfiguration(),
  retirer: (name) => tracking.retirer(name),
});

// Le fichier des projets : créé s'il manque, relu dès qu'il change. Un projet qui a quitté la liste — ou changé de dossier — perd ses terminaux et sa mise en service.
const tracking = followConfiguration({
  chemin: pathConfiguration(),
  surChangement: (configuration, gone) => {
    tell("configuration", shownEntry(), gone.flatMap((name) => terminals.quitter(name)));
    tellTheHome(home.relire());
    setTheMenuBar();
    // Un projet qui vient d'entrer reçoit ses couleurs ; écrites, elles reviennent par une relecture, qui n'a plus rien à tirer.
    if (configuration.nonRelu === undefined && !configuration.projets.every(({ couleurs: colors }) => whole(colors))) tint();
    void looks.change(barOf(configuration.projets));
  },
});
// Couleurs et ordre suivent le chef par `look-<id>.json` du gist (shared-list/look-sync.ts), jamais `project-<id>.json` ni la station.
const barOf = (list: readonly Project[]): OfTheBar[] => list.map(({ nom: name, depot: repository, couleurs: colors }) => ({ name, ...(repository === undefined ? {} : { repository }), ...(colors === undefined ? {} : { colors }) }));
// One `sharedList` for the list and the colors: one reading a minute at most, none during a quota pause.
const gistOfList = transportOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delayMs: 15_000 });
const theSharedList = sharedList({ transport: gistOfList, now: Date.now, quotaPause: () => budgetGitHub.enPauseJusqua() !== null });
const looks = lookSync({ list: theSharedList, idOf: gistOfList.repositoryId });
async function followLooks(): Promise<void> {
  const applied = await looks.pull(barOf(projects()));
  if (applied === null) return;
  for (const [name, colors] of applied.colors) {
    for (const role of ROLES) if (colors[role] !== projects().find(({ nom }) => nom === name)?.couleurs?.[role]) tracking.changerCouleur(name, role, colors[role]!);
  }
  for (const [place, name] of applied.order.entries()) if (projects()[place]?.nom !== name) tracking.ranger(name, place);
  await looks.flush();
}
// Les couleurs qui manquent aux projets, tirées et écrites dans le fichier (config.ts). Un fichier que l'app ne peut pas écrire garde ses projets sans couleur : la peau leur met la sienne.
function tint(): void {
  const refusal = tracking.colorer();
  if (refusal !== undefined) console.error(`brigade: the project colors could not be written — ${refusal}`);
}
// Les projets tels que l'app les montre : ceux du fichier. Un projet qu'une station sert ailleurs est lu du tableau de sa cuisine sur GitHub.
const projects = () => tracking.configuration().projets;
// La liste partagée (shared-list/) : ce que le gist a de plus que le fichier des projets se montre dans la barre, avec le nom que le `gh` de cet ordinateur donne à chaque identifiant.
const sharedProjects = followTheList({
  list: theSharedList,
  repositories: repositoriesOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delayMs: 15_000 }),
  now: Date.now,
});
const followTheSharedList = () => void sharedProjects.refresh().then((changed) => changed && tell("configuration", shownEntry(), []));
const shownEntry = () => ({ ...forTheBarOfFile(), ...withoutSharedBeforeFirst(withoutLateWhenQuiet(sharedProjects.view(projects()), quietOfFirstLaunch, Date.now()), projects().length) });
if (quietOfFirstLaunch !== null && Date.now() < quietOfFirstLaunch) setTimeout(() => tell("configuration", shownEntry(), []), quietOfFirstLaunch - Date.now() + 1000).unref();
const forTheBarOfFile = () => forTheBar(tracking.configuration(), readable, kitchens.ici, () => stationLocale?.tourne() === true, () => stationLocale?.redemarrage() ?? null, () => (role.role === "station" && stationLocale?.tourne() === true ? lineOfTheOlderKitchen(rootOfTheStation, versionOfRuntime(role.principal)) ?? null : null), () => stationLocale?.arretee() ?? null, (name) => (role.role === "station" && stationLocale?.tourne() === true ? lineOfTheRefusal(rootOfTheStation, name) ?? null : null));
// Un projet du fichier, qu'il s'ouvre ou non : sa cuisine se lit, et se vérifie, sans son dossier.
const knownOne = (name: unknown) => projects().find((candidate) => candidate.nom === name);

// Les projets de ses stations, sous elles : écrits et relus dans le gist de chacune (projects/projects.ts), à chaque lecture des stations.
const projectsOfStations = holdProjects({
  github: githubOfStations({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 }),
  stations: () => stations.vu()?.stations,
  depots: repositoriesOfChef({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 }),
  // La station de cet ordinateur : c'est elle que la page d'un projet appelle « this computer ».
  locale: () => (role.role === "station" ? localGist(rootOfTheStation) : null),
  surLecture: (seenOne) => {
    tell("projetsDesStations", seenOne);
  },
});
// Les stations que le chef a appairées, sur « Tous les projets » : lues sur GitHub par le `gh` du poste toutes les trente secondes (stations/stations.ts).
const stations = holdStations({
  versions: versionsInFile(join(dirname(pathConfiguration()), "versions-vues.json")),
  github: githubOfStations({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 }),
  surLecture: (seenOne) => {
    tell("stations", seenOne);
    void projectsOfStations.relire();
    void holdWhatProvidesThisComputer(seenOne);
  },
});
// Ce que la station de cet ordinateur fournit (stations/provides.ts) : `macos` sur un Mac, écrit à l'appairage ou réécrit s'il manque.
const whatProvidesHere = async () => whatProvidesThisComputer(process.platform, []);
let providesHeld = false;
async function holdWhatProvidesThisComputer(seenOne: SeenOfStations): Promise<void> {
  const here = stationLocale === undefined ? null : localGist(rootOfTheStation);
  if (providesHeld || here === null || !seenOne.stations.some(({ id }) => id === here)) return;
  providesHeld = true;
  try {
    if (await stations.tenirCeQuElleFournit(here, await whatProvidesHere())) console.error("brigade: this computer's station now says on GitHub what it provides");
  } catch (error) {
    providesHeld = false;
    console.error(`brigade: what this computer's station provides could not be written on GitHub — ${error instanceof Error ? error.message : String(error)}`);
  }
}
// Sur un ordinateur, l'app est une station (`role`), sous `station/`, qui tourne en fond sans dépendre de l'app (station-background/). L'app installée l'inscrit à l'ouverture de session ; ouverte, elle la rejoint ou la lance, et l'appaire seule. Journal : `station/fond.log`.
// The station is given the chef's GitLab token (GITLAB_TOKEN) only once the chef signed in to GitLab from the app (connection-gitlab.ts).
const glabHere = process.env.BRIGADE_GLAB_BIN || "glab";
const markOfGitLab = join(dirname(pathConfiguration()), "gitlab-sign-in");
const tokenOfGitLabForTheStation = tokenForTheStation({ glab: glabHere, delayMs: 10_000, signedIn: () => hasGitLabSignIn(markOfGitLab) });
const launchTheHost = (): void => {
  if (role.role === "station") void tokenOfGitLabForTheStation().then((token) => launchTheBackground({ node: locations.node, embarque: role.principal, racine: rootOfTheStation, env: withTheGitLabToken(process.env, token) }));
};
const stationOpening = (principal: string) => ({ system: { plateforme: platform, maison: homedir(), localAppData: process.env.LOCALAPPDATA, uid: userInfo().uid, executer: run, node: locations.node, hote: HOST, racine: rootOfTheStation, reglages: fileOfSettingsOfTheStation, embarque: principal, chemin: process.env.PATH, binaire: process.execPath, avertir: () => void explainOnce({ mark: join(dirname(pathConfiguration()), "background-explained"), show: showTheBackgroundNotice }) }, version: versionOfRuntime(principal), dire: (line: string) => console.error(line), lancer: launchTheHost });
const stationLocale =
  role.role === "station" && !installedAtLaunch
    ? holdTheStationOfBackground({
        racine: rootOfTheStation,
        inscrire: async (): Promise<Registration> => (locations.facon === "installee" ? openTheStation(stationOpening(role.principal)).then((registration) => (tell("configuration", shownEntry(), []), registration)) : { par: "aucune" }),
        ...(isOneMac(platform) ? { relancerParLaunchd: () => openTheStation(stationOpening(role.principal)) } : {}),
        lancer: launchTheHost,
        dire: (line) => console.error(line),
        appairer: async (code) => stations.appairer(code, await whatProvidesHere()),
        surChangement: () => tell("configuration", shownEntry(), []),
      })
    : undefined;
const claudeHere = claudeOf(process.env);
if (role.role === "poste") console.error(`brigade: this app is a workstation, not a station — ${role.pourquoi}: it pilots, nothing cooks here`);
// La vue nomme un projet ; seul un projet du fichier, et qui s'ouvre, a un espace.
function project(name: unknown): Project {
  const finds = projects().find((candidate) => candidate.nom === name);
  if (finds === undefined || finds.refus !== undefined) throw new Error(`project without a space: ${String(name)}`);
  return finds;
}

ipcMain.handle("demarrage", () => ({ poste: { nom: nameOfWorkstation(), mac: isOneMac(platform) }, configuration: shownEntry(), palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, calibrage: { modeles: MODELS, efforts: EFFORTS }, stations: stations.vu(), projetsDesStations: projectsOfStations.vu(), accueil: home.vu(), miseAJour: update.vu() }));
// Les couleurs d'un projet : le projet, le rôle — onglet ou accent — et une couleur de la palette ou libre `#rrggbb` (colors.ts). Écrite, elle arrive par `surConfiguration`. Rend la raison, si elle ne l'a pas été.
ipcMain.handle("colorer", (_, name: unknown, role: unknown, color: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name).refus;
  const wantedOne = choice(role, color);
  return "refus" in wantedOne ? wantedOne.refus : tracking.changerCouleur(aims.nom, wantedOne.role, wantedOne.valeur);
});
// « Start it again » : un seul essai de plus pour la station de cet ordinateur. Rend la raison, s'il rate.
ipcMain.handle("relancerLaStation", () => stationLocale?.relancer());
ipcMain.handle("changerBarreDeMenus", (_, active: unknown) => tracking.changerBarreDeMenus(active));
// Le sigle d'un projet (acronym.ts) : `null` le ramène à celui tiré du nom. Rend la raison, s'il n'a pas été écrit.
ipcMain.handle("changerSigle", (_, name: unknown, acronym: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? gone(name).refus : tracking.changerSigle(aims.nom, acronym);
});
// L'ordre des projets : le projet glissé et la place où il est lâché changent l'ordre du fichier (config.ts), qui revient par `surConfiguration`. Rend la raison, s'il n'a pas été changé.
ipcMain.handle("ranger", (_, name: unknown, rank: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name).refus;
  return typeof rank === "number" ? tracking.ranger(aims.nom, rank) : `nothing was done: “${String(rank)}” is not a place in the bar`;
});
const gone = (name: unknown) => ({ refus: `nothing was done: “${String(name)}” is no longer in the projects file` });
// Retirer un projet : ce qu'il en advient se décide dans removal.ts ; « Retirer de l'app » n'écrit que le fichier des projets.
ipcMain.handle("retrait", (_, name: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? undefined : removals.etat(aims);
});
ipcMain.handle("retirerDeLApp", async (_, name: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name);
  // Le geste écrit `removed` dans le gist partagé avant de retirer la ligne du fichier ; GitHub injoignable, rien n'est retiré.
  const refusal = await sharedProjects.remove(await repositoryOfProject(aims));
  return refusal === undefined ? removals.retirerDeLApp(aims) : { refus: `Not removed — ${refusal}` };
});
ipcMain.handle("espace", (_, name: unknown) => terminals.espace(project(name)));
// La vue s'est rechargée (Cmd+R) : les pty sont restés ici, elle retrouve chacun, avec ce qu'il avait écrit.
ipcMain.handle("terminauxOuverts", () => terminals.ouverts());
// « + shell » : les machines où ouvrir un shell (machines.ts) — ce poste. La vue n'en reçoit que l'identifiant et le titre.
ipcMain.handle("machines", (_, name: unknown) => {
  project(name);
  return machinesOf().map(({ id, titre: title }) => ({ id, titre: title }));
});
// La machine choisie, par son identifiant : le shell s'y ouvre dans une session neuve ; une machine qui n'est plus proposée n'ouvre rien.
ipcMain.handle("shell", (_, name: unknown, machine: unknown) => {
  const aims = project(name);
  const chosenOne = machineChosen(machinesOf(), machine);
  return chosenOne === undefined ? { refus: `nothing was opened: “${String(machine)}” is not among the machines this project offers any more` } : terminals.ouvrir(aims, chosenOne.cible);
});
ipcMain.handle("fermerShell", (_, id: unknown) => (typeof id === "number" ? terminals.fermerShell(id) : { refus: "nothing was closed: no shell is named" }));
// Une carte de T'attend : une demande en prose est écrite dans le second, affichée, et rien ne l'envoie. La phrase se compose ici (request.ts) de ce que le bloc `attend` en dit — jamais d'un texte venu de la vue. Rien pour un ticket que le bloc ne nomme pas.
ipcMain.handle("demander", (_, name: unknown, ticket: unknown) => {
  const aims = project(name);
  if (typeof ticket !== "number") return undefined;
  const said = facts.attendu(aims.nom, ticket);
  const gives = said === undefined ? facts.ticket(aims.nom, ticket) : undefined;
  if (said === undefined && gives === undefined) return undefined;
  const written = said !== undefined ? requestOf(aims.nom, ticket, said.lignes, said.titre) : requestOnTheTicket(aims.nom, ticket, gives?.etat, gives?.titre);
  return "refus" in written ? written : terminals.inscrire(aims, written.demande, noteOfTheRequest);
});
// Les gestes de la fiche d'un ticket (card-actions.ts) : ceux qui tranchent ce qu'on attend du chef, puis ceux que la table du chef permet pour son état, chacun avec son prix.
ipcMain.handle("lireConversationDeCarte", (_, name: unknown, ticket: unknown) => (typeof name === "string" && typeof ticket === "number" ? cardConversations.lire(name, ticket) : { messages: [], enCours: false }));
ipcMain.handle("envoyerALaCarte", async (_, name: unknown, ticket: unknown, message: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined || typeof ticket !== "number") return { refus: "nothing was sent: the card names no ticket of a known project" };
  return cardConversations.envoyer(aims.nom, { depot: await repositoryOfProject(aims), numero: ticket, dossier: aims.dossier, ticketStore: ticketStoreOfFolder(aims.dossier) }, message);
});
ipcMain.handle("gestesDeFiche", (_, card: unknown) => actionsOfCard(card));
// Réglages du `gh` du poste pour lire une issue : la question d'une carte de T'attend (question.ts) à l'ouverture de sa fiche.
const settingsGh = () => ({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 });
// « ask the second », au clic : `/brigade:ask <ticket> ` est écrit dans le second du projet, sans Entrée (discussion.ts).
ipcMain.handle("demanderAuSecond", (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? { refus: gone(name).refus } : askAtSecond((command) => terminals.inscrire(aims, command, noteOfTheQuestion), aims, ticket);
});
// « ask the second », sur une carte de TODO : son numéro, sa question et ce que son issue dit, écrits dans le second sans Entrée (handover-second.ts).
ipcMain.handle("passerAuSecond", (_, name: unknown, ticket: unknown, question: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { refus: gone(name).refus };
  const read = async (number: number) => discussionOfGitHub(settingsGh(), await repositoryOfProject(aims), number);
  return passAtSecond((message) => terminals.inscrire(aims, message, noteOfTheHandover), read, aims, ticket, question);
});
// The long-term question card (board/direction-card.ts): its question is written in the second, without Enter.
ipcMain.handle("passerLaDirectionAuSecond", (_, name: unknown, question: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { refus: gone(name).refus };
  if (typeof question !== "string" || question.trim() === "") return { refus: "nothing was written: the card has no question" };
  return terminals.inscrire(aims, messageToSecond(question), noteOfTheHandover);
});
// Le titre d'une issue hors rail : lu par le `gh` du poste, à l'adresse que la box a rendue pour ce ticket, jamais une adresse de la vue.
ipcMain.handle("lireTitre", (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return undefined;
  const address = facts.adresse(aims.nom, ticket);
  return address === undefined ? { sans: "the station gave no https address for this issue: the app has nothing to read" } : titleOf(settingsGh(), address);
});
// « Add a project » : les dépôts du chef, lus par le `gh` du poste, entre lesquels il choisit.
ipcMain.handle("depotsDuChef", () => projectsOfStations.depots());
// Un dépôt quelconque, lu par son nom — public et pas au chef compris : sa branche par défaut, ou le refus.
const readTheRepository = readOneRepository({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 });
ipcMain.handle("lireUnDepot", (_, repository: unknown) => readTheRepository(repository));
// The same on gitlab.com, by `glab`: asked only once the chef picked GitLab and is signed in to it.
const glabSettings = { glab: glabHere, delaiMs: 30_000 };
const listOfGitLab = projectsOfChefOnGitLab(glabSettings);
const readTheProjectOnGitLab = readOneProjectOnGitLab(glabSettings);
ipcMain.handle("depotsGitLab", () => listOfGitLab().then((depots) => ({ depots }), (error: unknown) => ({ refus: `your projects could not be read on GitLab — ${error instanceof Error ? error.message : String(error)}` })));
ipcMain.handle("lireUnProjetGitLab", (_, path: unknown) => readTheProjectOnGitLab(path));
// Les dossiers de la cuisine de cet ordinateur pour un projet : son clone (runtime/src/shared/projects.ts) et les worktrees de ses cooks (runtime/src/kitchen/main.ts), en lecture seule. Un téléphone n'a pas de station.
ipcMain.handle("dossiersDeLaStation", async (_, name: unknown): Promise<FoldersOfTheStation> => {
  if (role.role !== "station") return { refus: "this device runs no station" };
  if (typeof name !== "string" || name === "") return { refus: "its folders could not be read", detail: `${String(name)} is not a project name` };
  try {
    const { projectsOfTheKitchen } = await ofRuntime<typeof import("../../runtime/src/shared/projects.ts")>("shared", "projects.ts");
    const served = projectsOfTheKitchen(rootOfTheStation).find((project) => project.name === name);
    return { clone: served?.clone ?? join(rootOfTheStation, name, "depot"), worktrees: join(rootOfTheStation, "kitchen", name, "worktrees") };
  } catch (error) {
    return { refus: "its folders could not be read", detail: error instanceof Error ? error.message : String(error) };
  }
});
// Les dossiers et la porte réseau de la station, changés depuis sa page : un fichier de cette machine (settings-of-the-station.ts). Le bac à sable est « off » dès qu'un projet cuisiné ici a reçu « continuer sans » (suivi publié par la principale).
const withoutSandbox = () => (projectsOfStations.vu()?.projets ?? []).some((project) => project.onboarding?.sansBacASable === true && project.suiviPar?.id === projectsOfStations.vu()?.locale);
// Les clones de la cuisine sont sous le répertoire de la station, ses worktrees sous `kitchen/` (runtime/src/kitchen/).
const lacksHere = lacksOfEngine(CODEX.engineBinary());
ipcMain.handle("reglagesDeLaStation:lire", () => (role.role !== "station" ? { refus: "this device runs no station" } : shownSettings(readTheSettingsOfStation(fileOfSettingsOfTheStation, { clone: rootOfTheStation, worktrees: join(rootOfTheStation, "kitchen") }, withoutSandbox()), rootOfTheStation, lacksHere)));
ipcMain.handle("reglagesDeLaStation:ecrire", (_, change: unknown) => {
  const asked = typeof change === "object" && change !== null ? (change as Change) : {};
  return role.role !== "station" ? { refus: "this device runs no station" } : (rejectsWhatLacks(asked, lacksHere) ?? writeSettingsOfTheStation(fileOfSettingsOfTheStation, asked));
});
ipcMain.handle("demenagerLaCuisine", (_, name: unknown, to: unknown) => projectsOfStations.demenager(name, to));
// La page GitHub où autoriser brigade sur un dépôt : seulement une de celles qu'une station a publiées.
ipcMain.handle("autoriserSurGitHub", (_, url: unknown) => {
  return opens(typeof url === "string" && projectsOfStations.pages().includes(url) ? url : undefined);
});
// La connexion à GitHub, par le geste du `gh` de ce poste (connection-github.ts) ; seule la cuisine se lit dans le runtime (runtime/src/kitchen/).
const ghHere = process.env.BRIGADE_GH_BIN || "gh";
const ofRuntime = <M>(...path: string[]) => import(pathToFileURL(join(locations.runtime, "src", ...path)).href) as Promise<M>;
// Les pages qu'un échec a nommées — installer `gh`, la version Android : seules celles-là s'ouvrent depuis l'écran.
const pagesOfFirst = new Set<string>();
const connectionGitHub = holdConnectionGitHub({
  commande: async () => signInToGitHub(ghHere),
  env: process.env,
  ouvrir: (address) => shell.openExternal(address),
  apres: (end) => {
    accountConnected.oublier();
    tell("connexionGitHub", end);
  },
});
// GitLab (gitlab.com), by `glab`: asked only when the chef picks GitLab; a failure reaches the view the way GitHub's does.
// Signed in: the mark is written and the station starts again, to be given the token.
const signedInToGitLab = () => {
  markGitLabSignIn(markOfGitLab);
  if (stationLocale === undefined) return;
  void tokenOfGitLabForTheStation()
    .then((token) => restartTheHostWithTheToken({ root: rootOfTheStation, token, restart: () => stationLocale.relancer() }))
    .then((why) => why === undefined || console.error(`brigade: the station was not started again with the GitLab token — ${why}`));
};
const connectionGitLab = holdConnectionGitLab({
  glab: glabHere,
  env: process.env,
  open: (address) => shell.openExternal(address),
  after: (end) => {
    if ("connecte" in end) signedInToGitLab();
    tell("connexionGitLab", end);
  },
});
ipcMain.handle("seConnecterAGitLab", async () => {
  const start = await connectionGitLab();
  if ("connecte" in start) signedInToGitLab();
  return start;
});
ipcMain.handle("compteGitLab", () => readTheAccountGitLab({ glab: glabHere, env: process.env }));
// The token reaches the station at its next launch; git on this computer gets gitlab.com's credentials, with no prompt.
ipcMain.handle("preterGitLabAGit", () => lendTheGitLabSignInToGit({ git: process.env.BRIGADE_GIT_BIN || "git", glab: glabHere, env: process.env }));
// Le compte GitHub que le `gh` de cet ordinateur tient, pour « Add a project » (connection-github.ts) — relu par la vue après une connexion.
ipcMain.handle("compteGitHub", async () => {
  const readOne = await readTheAccountGitHub({ gh: ghHere, env: process.env });
  if ("lien" in readOne && readOne.lien !== undefined) pagesOfFirst.add(readOne.lien);
  return readOne;
});
// Les prérequis d'un nouveau venu, d'un appel, et le login de Claude Code que l'app mène elle-même (prerequisites.ts).
for (const page of PAGES_OF_PREREQUISITES) pagesOfFirst.add(page);
const loginOfClaude = holdLoginOfClaude({ claude: claudeHere, env: process.env });
ipcMain.handle("prerequis", async () => {
  const needsGlab = projects().some((project) => ticketStoreOfFolder(project.dossier) === "gitlab");
  const read = await checkThePrerequisites({ git: process.env.BRIGADE_GIT_BIN || "git", gh: ghHere, claude: claudeHere, codex: onCodex(), env: process.env, ...(needsGlab ? { glab: process.env.BRIGADE_GLAB_BIN || "glab" } : {}) });
  recordPrerequisites(recordStep, read);
  return read;
});
// The two steps only the view knows: the demo offered, the add-project screen opened.
ipcMain.handle("noterEtape", (_, step: unknown) => {
  if (step === "demo-offered" || step === "add-project-opened") recordStep(step);
});
ipcMain.handle("seConnecterAClaude", () => loginOfClaude());
const holdThePage = <T extends { link?: string }>(rendered: T): T => {
  if (rendered.link !== undefined) pagesOfFirst.add(rendered.link);
  return rendered;
};
// Un projet ouvert d'un clic depuis « Add a project » (first-launch.ts) : sa copie reprise ou clonée par le `gh` (local-copy.ts), puis ajouté au fichier des projets, une fois Claude Code connecté.
const openOneProjectOfAStation = openOfAStation({
  ouvrirLaCopie: (options) => openTheLocalCopy({ ...options, gh: ghHere, glab: glabHere, git: process.env.BRIGADE_GIT_BIN || "git", env: process.env }),
  lireLaBase: async (folder) => (await readClone(process.env.BRIGADE_GIT_BIN || "git", folder)).base,
  configuration: () => tracking.configuration(),
  ajouter: (project) => {
    const refusal = tracking.ajouter(project);
    if (refusal === undefined && project.depot !== undefined) void sharedProjects.add(project.depot).then(() => tell("configuration", shownEntry(), []));
    return refusal;
  },
  progres: (repository, step) => tell("ouverture", repository, step),
  engineName: () => (onCodex() ? "Codex" : "Claude Code"),
  connexionClaude: async () => connectionOfTheSession(await (onCodex() ? sessionOfCodex(process.env) : sessionOfClaude(claudeHere, process.env))),
});
ipcMain.handle("ouvrirDUneStation", async (_, name: unknown, repository: unknown, base: unknown, where: unknown) => {
  // GitLab, when the chef picked it: its code is cloned from gitlab.com, so git is first lent the GitLab sign-in (git-sign-in.ts).
  const { services, ticketsRepo } = (typeof where === "object" && where !== null ? where : {}) as { services?: unknown; ticketsRepo?: unknown };
  const picked = servicesOf(services as Record<string, unknown> | undefined);
  if (usesGitLab(picked)) await lendTheGitLabSignInToGit({ git: process.env.BRIGADE_GIT_BIN || "git", glab: glabHere, env: process.env }).catch(() => undefined);
  const opening = await openOneProjectOfAStation(name, repository, base, { services: picked, ticketsRepo });
  return opening.state === "failed" && "link" in opening ? holdThePage(opening) : opening;
});
// Le dépôt de démonstration (demo/demo.ts) : créé sur le compte du chef, déjà préparé, puis ouvert comme tout projet.
ipcMain.handle("creerLaDemo", () => startTheDemo({ record: recordStep, create: createTheDemo, open: openOneProjectOfAStation, serve: serveThisHere }));
ipcMain.handle("suivreLaDemo", (_, repository: unknown, issue: unknown) => followTheDemo(String(repository), Number(issue)).then((followed) => (recordFollowed(recordStep, followed), followed)));
ipcMain.handle("fusionnerLaDemo", (_, repository: unknown, pr: unknown) => mergeTheDemo(String(repository), Number(pr)).then((merged) => (merged.state === "merged" && recordStep("pr-merged"), merged)));
// Les projets que la cuisine de cet ordinateur sert : les dépôts de son fichier des projets (runtime/src/shared/projects.ts).
ipcMain.handle("projetsServis", async () => {
  if (role.role !== "station") return undefined;
  const { projectsOfTheKitchen } = await ofRuntime<typeof import("../../runtime/src/shared/projects.ts")>("shared", "projects.ts");
  return { depots: projectsOfTheKitchen(rootOfTheStation).map(({ repo }) => repo) };
});
// « This computer » sur un projet : sa ligne entre dans le fichier des projets de la cuisine (serve-here.ts), que la station relit seule.
async function serveThisHere(repository: unknown) {
  if (role.role !== "station") return { refus: "this device has no kitchen to serve a project" };
  const repo = typeof repository === "string" ? repository.trim() : "";
  const known = projects().find((project) => project.depot?.toLowerCase() === repo.toLowerCase());
  const probes = probesOfThisMachine(claudeHere);
  const git = process.env.BRIGADE_GIT_BIN || "git";
  return serveHere({
    stationDir: rootOfTheStation,
    repository: repo,
    host: known?.code === "gitlab" ? "gitlab" : "github",
    project: known === undefined ? undefined : { nom: known.nom, dossier: known.dossier, ...(known.base === undefined ? {} : { base: known.base }), ...(known.ticketsDepot === undefined ? {} : { ticketsDepot: known.ticketsDepot }) },
    probes,
    openCopy: ({ root, ...options }) => openTheLocalCopy({ ...options, gh: ghHere, glab: glabHere, git, env: { ...process.env, BRIGADE_PROJECTS_DIR: root } }),
    readBase: async (folder) => (await readClone(git, folder)).base ?? undefined,
    lendSignIn: () => (known?.code === "gitlab" ? lendTheGitLabSignInToGit({ git, glab: glabHere, env: process.env }) : lendTheSignInToGit({ git, gh: ghHere, env: process.env })),
  });
}
ipcMain.handle("servirUnProjet", async (_, repository: unknown, served: unknown) =>
  served !== true && role.role === "station" ? { refus: "a project is given back to the box from its own Stations tab, not from this computer's list" } : serveThisHere(repository));
// The first start after the update: the list the shared gist starts from (shared-list/migration.ts), shown for confirmation.
const migration = holdTheMigration({
  list: sharedList({ transport: transportOfGh({ gh: ghHere, delayMs: 30_000 }), now: Date.now, quotaPause: () => false }),
  call: callGitHub,
  sources: {
    computer: async () => Promise.all(projects().map(repositoryOfProject)),
    station: async () => (role.role !== "station" ? [] : (await ofRuntime<typeof import("../../runtime/src/shared/projects.ts")>("shared", "projects.ts")).projectsOfTheKitchen(rootOfTheStation).map(({ repo }) => repo)),
    phone: async () => (await readTheProjectsOfAccount(callGitHub)).map(({ depot }) => depot),
  },
});
ipcMain.handle("migration", () => migration.see());
ipcMain.handle("migrationConfirmee", () => migration.confirm().then(() => undefined, (error: Error) => ({ refus: error.message })));
ipcMain.handle("migrationAnnulee", () => migration.cancel());
const READY = { ready: true, missingBindings: false, missingLabels: [] };
ipcMain.handle("checkRepoSetup", () => READY);
ipcMain.handle("runRepoSetup", () => READY);
ipcMain.handle("seConnecterAGitHub", async () => {
  const start = await connectionGitHub();
  if (!("page" in start)) return start;
  pagesOfFirst.add(start.page);
  // Safari passe devant l'app : le code, caché derrière, se colle depuis le presse-papiers.
  clipboard.writeText(start.code);
  return { ...start, copie: true };
});
ipcMain.handle("ouvrirLaPage", (_, url: unknown) => {
  return opens(typeof url === "string" && (pagesOfFirst.has(url) || url === "https://github.com/new" || terminals.pagesDesOutils().has(url)) ? url : undefined);
});
// Les labels d'une issue et le commentaire du chef, lus et changés depuis une fiche (priority.ts, actions-github.ts), par le jeton du `gh`.
const clientOfGitHubLabels = clientOfThePriority({ jeton: tokenOfGh({ gh: ghHere, delaiMs: 10_000 }), appeler: callGitHub, envoyer: sendByFetch() });
const clientOfGitLabLabels = clientOfThePriority({ jeton: tokenOfGitLab, appeler: callGitLab, envoyer: sendByFetch(), provider: "gitlab" });
const clientOfLabels = clientOfGitHubLabels;
const clientOfTickets = (project: Project) => (project.tickets === "gitlab" ? clientOfGitLabLabels : clientOfGitHubLabels);
const branchOfProject = (project: Project) => project.base ?? projectsOfStations.vu()?.projets.find(({ nom: name }) => name === project.nom)?.base ?? null;
// Le savoir-faire du projet, sous Settings (vue/know-how/) : `.brigade/know-how.md` lu sur sa branche d'intégration, une entrée changée proposée par une pull request vers elle.
const knowledgeOf = (name: unknown) => ({ nom: name, projet: knownOne(name), depotDe: repositoryOfProject, brancheDe: branchOfProject, client: clientOfLabels });
// Les réglages que la cuisine applique au projet, sous Settings (vue/kitchen-settings/) : lus sur sa branche de base, sans rien écrire.
ipcMain.handle("reglagesDeLaCuisine", async (_, name: unknown) => {
  const project = knownOne(name);
  return shownKitchenSettings(await readTheKitchenSettingsOfProject({ ...knowledgeOf(name), fichier: (repository, path, branch) => (project === undefined ? githubHost(repository, clientOfLabels.lire) : hostOfProject(project, repository)).file(path, branch) }));
});
ipcMain.handle("changerUnReglageDeLaCuisine", async (_, name: unknown, change: unknown) => {
  const rendered = await changeTheSetting({ ...knowledgeOf(name), changement: change, hoteDe: hostOfProject });
  if ("pr" in rendered) proposalsOfSetting.add(rendered.pr);
  return rendered;
});
ipcMain.handle("savoirDuProjet", (_, name: unknown) => readTheKnowledgeOfProject(knowledgeOf(name)));
ipcMain.handle("changerLeSavoir", async (_, name: unknown, change: unknown) => {
  const rendered = await changeTheKnowledge({ ...knowledgeOf(name), changement: change });
  if ("pr" in rendered) proposalsOfSetting.add(rendered.pr);
  return rendered;
});
// Les pull requests que l'app a ouvertes : seule l'une d'elles s'ouvre depuis l'écran.
const proposalsOfSetting = new Set<string>();
// The kitchen's agents the Agents tab reads (team-of-the-box.ts): from GitHub alone, its board and what the agents signed there. Only a ticket address that reading gave opens.
const readsOfAgents: MemoryOfReads = new Map();
const linksOfAgents = new Set<string>();
ipcMain.handle("agentsAtWork", async (_, name: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) throw new Error(`${String(name)} is no longer in the projects file`);
  const read = await readTheAgents({ station: hostname(), cooksHere: kitchens.cuisineDe(aims) !== undefined, board: () => boards.lire(aims), repository: await repositoryOfProject(aims), call: readConditional(aims.tickets === "gitlab" ? callGitLab : callUnderBudget, readsOfAgents), provider: providerOf(aims.tickets), now: Date.now, closerSaid: () => closerSaid(rootOfTheStation, aims.nom) });
  for (const { now, actions } of read.agents) for (const { url } of [...now, ...actions]) if (URL.parse(url)?.protocol === "https:") linksOfAgents.add(url);
  return read;
});
ipcMain.handle("openAgentLink", (_, url: unknown) => opens(typeof url === "string" && linksOfAgents.has(url) ? url : undefined));
// La fiche du projet, sous Settings : `.brigade/fiche-projet.json` dans le dossier du projet (vue/card-project/card-project-folder.ts).
ipcMain.handle("lireUnFichierDuProjet", (_, name: unknown, path: unknown) => readInTheProject(knownOne(name), path));
ipcMain.handle("ecrireUnFichierDuProjet", (_, name: unknown, path: unknown, text: unknown) => writeInTheProject(knownOne(name), path, text));
ipcMain.handle("ouvrirLaProposition", (_, url: unknown) => {
  return opens(typeof url === "string" && proposalsOfSetting.has(url) ? url : undefined);
});
// La mise à jour de l'app installée (update/state.ts) : son état, et « installer maintenant » — l'app se ferme, ou elle dit pourquoi elle reste sur sa version.
ipcMain.handle("miseAJour", () => update.vu());
ipcMain.handle("installerMiseAJour", () => update.installerMaintenant());
// La ligne d'une version plus haute : le dernier avis, et son lien ouvert dans le navigateur — celui de l'avis, et lui seul.
ipcMain.handle("avisDeVersion", () => opinionOfVersion);
ipcMain.handle("avisDeFond", () => (backgroundNotice === undefined ? undefined : { title: backgroundNotice.title, body: backgroundNotice.body }));
ipcMain.handle("avisDeFondVu", () => {
  backgroundNotice?.seen(true);
  backgroundNotice = undefined;
});
ipcMain.handle("finDuSilence", () => quietOfFirstLaunch);
ipcMain.handle("telechargerVersion", async (_, url: unknown) => {
  return opens(typeof url === "string" && (await opinionOfVersion)?.url === url ? url : undefined);
});
// La réponse du chef à une carte de TODO (card-todo.ts) : postée sur son issue par le jeton du `gh` (board-actions/answer-github.ts).
ipcMain.handle("repondreCarte", async (_, name: unknown, ticket: unknown, answer: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return undefined;
  const chef = facts.chef(aims.nom, ticket);
  if (chef === undefined) return { refus: WITHOUT_DONE.carte, detail: "" };
  const rendered = await answerOnGithub({ depot: await repositoryOfProject(aims), ticket, chef, reponse: answer, client: clientOfTickets(aims) });
  if ("repondue" in rendered) boards.oublier();
  return rendered;
});
// A design request: its images are read from the project's own repository, and the answer is one comment, never a merge.
ipcMain.handle("readDesign", async (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  return aims === undefined || typeof ticket !== "number" ? { refused: "this project or ticket is not known" } : readDesign({ repository: await repositoryOfProject(aims), ticket, read: clientOfTickets(aims).lire, provider: providerOf(aims.tickets) });
});
ipcMain.handle("answerDesign", async (_, name: unknown, ticket: unknown, answer: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined || typeof ticket !== "number") return { notSent: "nothing was sent: this project or ticket is not known" };
  const sent = await answerDesign({ repository: await repositoryOfProject(aims), ticket, answer: answer as Parameters<typeof answerDesign>[0]["answer"], client: clientOfTickets(aims) });
  if ("sent" in sent || "unknown" in sent) boards.oublier();
  return sent;
});
// A card to look at: dismissed, or answered with a remark that files a new ticket (board-actions/look-github.ts).
ipcMain.handle("readLook", async (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  const card = aims === undefined ? undefined : facts.look(aims.nom, ticket);
  return aims === undefined || card === undefined ? { refused: "this card is not on the last reading" } : readDesign({ repository: await repositoryOfProject(aims), ticket: card.ticket, read: clientOfTickets(aims).lire, provider: providerOf(aims.tickets), look: card });
});
ipcMain.handle("dismissLook", async (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { notSent: "nothing was sent: this project is not known" };
  const sent = await dismissLook({ depot: await repositoryOfProject(aims), card: facts.look(aims.nom, ticket), client: clientOfTickets(aims) });
  if ("sent" in sent) boards.oublier();
  return sent;
});
ipcMain.handle("remarkOnLook", async (_, name: unknown, ticket: unknown, remark: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { notSent: "nothing was sent: this project is not known" };
  const sent = await remarkOnLook({ depot: await repositoryOfProject(aims), card: facts.look(aims.nom, ticket), remark, client: clientOfTickets(aims) });
  if ("sent" in sent || "unknown" in sent) boards.oublier();
  return sent;
});
// Les deux liens d'un projet en lecture seule : la page n'est ouverte que pour un dépôt que la dernière lecture dit tel (board/read.ts).
ipcMain.handle("ouvrirLectureSeule", (_, name: unknown, page: unknown) => {
  return opens(knownOne(name) === undefined ? undefined : pageOfFacts(boards.dernier(name)?.faits, page));
});
// Un projet refusé n'a pas d'espace, mais sa box se lit quand même.
ipcMain.on("regarder", (_, name: unknown, request: number) => ((nameOfOpen = name), look(projects().filter((candidate) => candidate.nom === name), ["status"], request)));
// « Tous les projets » : le `status` de chacun — ce que l'accueil dit en une ligne et que `faits` ne porte pas.
ipcMain.on("tous", (_, request: number) => ((nameOfOpen = null), look(projects(), ["status"], request)));
ipcMain.on("faits", (_, request: number) => {
  facts.oublier();
  tellTheHome(home.oublier());
  factsWatch.regarder(projects(), [COMMAND], request);
});
// « réessayer maintenant » : le tableau est relu tout de suite sur GitHub, sans effacer ce qui en était tenu.
ipcMain.on("relireBox", (_, request: number) => {
  boards.oublier();
  factsWatch.regarder(projects(), [COMMAND], request);
});
// Un ticket du rail s'ouvre sur son issue, dans le navigateur, à l'adresse que la box a rendue (facts.ts).
ipcMain.handle("ouvrirIssue", (_, name: unknown, ticket: unknown) => opens(facts.adresse(name, ticket)));
// Un ticket de Livré s'ouvre aussi sur sa PR mergée, à l'adresse que la box a donnée (facts.ts).
ipcMain.handle("ouvrirPr", (_, name: unknown, ticket: unknown) => opens(facts.pr(name, ticket)));
ipcMain.on("ecrire", (_, id: number, data: string) => terminals.ecrire(id, data));
ipcMain.on("redimensionner", (_, id: number, columns: number, lines: number) => terminals.redimensionner(id, columns, lines));
ipcMain.on("scroll", (_, id: number, lines: number) => terminals.scroll(id, lines));

// Les pty appartiennent à l'app, pas à la fenêtre — mais il n'y a qu'une fenêtre : la fermer, c'est quitter, et quitter arrête tous les terminaux.
app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => {
  tracking.fermer();
  menuBar.fermer();
  terminals.fermer();
  turns.fermer();
  standby.fermer();
  factsWatch.fermer();
  update.fermer();
  clearInterval(verificationsOfVersion);
  stations.fermer();
  // La station de l'ordinateur ne s'arrête pas avec l'app, même pour sa mise à jour — sauf sous Windows, où l'installeur remplace le `node` que la station de fond joue : son hôte est arrêté, la station avec lui, et l'app rouverte la relance.
  const hostOfBackground = quitForUpdate && platform === "win32" ? stationLocale?.pid() : undefined;
  stationLocale?.fermer();
  if (hostOfBackground !== undefined) {
    try {
      process.kill(hostOfBackground);
    } catch (error) {
      console.error(`brigade: the background station (pid ${hostOfBackground}) could not be stopped for the app update — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
});
// Revenir à l'app relit le fichier : le chef revient peut-être de son éditeur.
app.on("browser-window-focus", () => {
  tracking.relire();
});

// Sous Windows, une notification n'apparaît que pour une app qui a son identifiant de modèle d'application : celui d'Electron lancé depuis le dépôt est son exécutable.
if (platform === "win32") app.setAppUserModelId(process.execPath);

// Pas d'`await` au premier niveau : Electron n'annonce « prêt » qu'une fois ce module chargé en entier.
void app.whenReady().then(() => {
  if (installedAtLaunch) return app.quit();
  // Mac installé : le .app porte son icône. Windows : l'exécutable garde celle d'Electron, la fenêtre reçoit donc la sienne — le `Brigade.ico` à côté de l'exécutable une fois installée.
  const icon = join(import.meta.dirname, "..", "packaging", "icones", "Brigade-1024.png");
  const iconDock = join(import.meta.dirname, "..", "packaging", "icones", "Brigade-dock-1024.png");
  const iconWindows = app.isPackaged ? join(dirname(process.execPath), "Brigade.ico") : icon;
  // Sur un Mac, le .dmg est empaqueté (son exécutable s'appelle Brigade) : l'icône du Dock est celle de son bundle.
  if (isOneMac(platform) && !app.isPackaged) setTheIconOfDock(iconDock, (path) => app.dock?.setIcon(path));
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuOfTheApp((url) => shell.openExternal(url), isOneMac(platform))));
  window = new BrowserWindow({
    ...(platform === "win32" ? { icon: iconWindows } : {}),
    width: 1280,
    height: 800,
    // Le plancher : la moitié de la largeur d'ouverture. En deçà, la peau ne tient plus (vue.css).
    minWidth: 640,
    minHeight: 400,
    title: "brigade",
    // Le fond de la fenêtre avant que la vue ne se peigne : celui de la peau (`--surface-page`, vue/tokens.css).
    backgroundColor: "#151310",
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs") },
  });
  barReady = true;
  setTheMenuBar();
  update.demarrer();
  checkTheVersion();
  verificationsOfVersion = setInterval(checkTheVersion, CADENCE_OF_VERSIONS_MS);
  tint();
  followTheSharedList();
  setInterval(followTheSharedList, 15_000);
  void followLooks();
  setInterval(() => void followLooks(), READ_EVERY_MS).unref();
  return window.loadFile(join(import.meta.dirname, "vue/index.html"));
}).catch((error: unknown) => {
  // Un démarrage qui échoue ne reste pas muet : le chef lit en une phrase que la fenêtre ne s'ouvre pas, et quoi faire.
  console.error(`brigade: the window could not be shown — ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  dialog.showErrorBox("brigade could not start", `Brigade could not show its window, so quit it and open it again, and if it still does not show, download it again from ${RELEASES_URL} and reinstall it.`);
  app.quit();
});
