import { readTheTokensByTicket, readTheTokensOfProject, runTheTokensCommand } from "./tokens-of-project.ts";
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
import { CLAUDE, CODEX, engineOfSettings } from "./engine/index.ts";
import { askAtSecond, noteOfTheQuestion } from "./discussion.ts";
import { noteOfTheHandover, passAtSecond } from "./handover-second.ts";
import { discussionOfGitHub } from "./card-github.ts";
import { pathConfiguration, EXAMPLE, type Project } from "./config.ts";
import { quietUntil, withoutLateWhenQuiet } from "./first-launch-quiet.ts";
import { readTheAgents } from "./team-of-the-box.ts";
import { writeInTheProject, readInTheProject } from "./vue/settings/project-sheet-folder.ts";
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
import { withThePlayCard, titlesMergedSince, messageOfPlayAnswer } from "./board/play-card.ts";
import { withWhatAwaitingTheChef } from "./board/wait-of-chef.ts";
import { withTokensByRole } from "./board/tokens-by-role.ts";
import { readConditional, type MemoryOfReads } from "./board/rail-github.ts";
import { shareOfCardsAssigned, holdTheLogin } from "./vue/connection-github/cards-assigned.ts";
import { tokenOfGh } from "./account/board/token-gh.ts";
import { holdTheMigration } from "./shared-list/migration.ts";
import { readTheProjectsOfAccount } from "./account/read-github-phone.ts";
import { keptReadsInFile } from "./board/kept-reads.ts";
import { readingUnderBudget, holdTheBudgetGitHub } from "./budget-github.ts";
import { holdTheQuotaGitHub, withTheQuota } from "./quota-github.ts";
import { holdTheDetailsGitHub, type CardKey } from "./details-github.ts";
import { holdTheGreenOfMain } from "./main-green-github.ts"; import { holdTheReviewImages } from "./review-images-github.ts";
import { RELEASES_URL } from "./update/android.ts";
import { FRESHNESS_MAX_OF_A_READ_MS } from "./vue/projects-served/freshness.ts";
import { readTheBoardOfRepository, type ReadOfBoardOfRepository } from "./board/read.ts";
import { pageOfFacts } from "./read-only.ts";
import { openStandbyOfBoard, holdReadsOfBoard } from "./board/rail.ts";
import { WITHOUT_DONE } from "./actions-github.ts";
import { requestOf, requestOnTheTicket, noteOfTheRequest } from "./request.ts";
import { actionsOfCard } from "./card-actions.ts";
import { clientOfThePriority, sendByFetch } from "./priority.ts";
import { readTheKitchenSettingsOfProject, shownKitchenSettings } from "../../runtime/src/shared/kitchen-settings-of-project.ts";
import { endpointHosts } from "../../runtime/src/shared/endpoint-settings.ts";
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
import { tryThenWrite, readSettingsOfTheStation as readTheSettingsOfStation, shownSettings, lacksOfEngine, rejectsWhatLacks, ENGINES_SHOWN, type Change } from "./settings-of-the-station.ts";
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
import { claudeOf, connectionOfTheEngine, openOfAStation } from "./first-launch.ts";
import { openTheLocalCopy } from "./account/local-copy.ts";
import { enginesHere } from "./engine/here.ts";
import { ticketStoreOfFolder } from "./second/card/store.ts";
import { checkThePrerequisites, holdLoginOfClaude, PAGES_OF_PREREQUISITES, refusalWithoutGlab } from "./prerequisites.ts";
import { canNameAKitchen, servedHere, probesOfThisMachine, serveHere, stopServingHere } from "./serve-here.ts";
import { enginesDeclaredBy } from "./engine/allowed.ts";
import { titleOf } from "./question.ts";
import { openTurns } from "./input.ts";
import { holdRemovals, type WhereServed } from "./removal.ts";
import { FOLDER as FOLDER_OF_SETUP, setTheSetup } from "./setup/setup.ts";
import { memoriesInFile } from "./memories.ts";
import { playerInFile } from "./play.ts";
import { githubOfStations } from "./account/stations/github.ts";
import { holdStations, type SeenOfStations } from "./stations/stations.ts";
import { versionsInFile } from "./stations/versions.ts";
import { followConfiguration } from "./tracking.ts";
import { openTerminals } from "./terminals.ts";

const locations = locationsOf({ ressources: process.resourcesPath, src: import.meta.dirname, env: process.env });
const platform = process.platform;
const shellHere = shellOfWorkstation(platform, process.env);
const path = pathOf({ emplacements: locations, env: process.env, maison: homedir(), plateforme: platform, duShell: () => (platform === "win32" ? undefined : readPathOfShell(shellHere.commande, 10_000)) });
if (path !== undefined) process.env.PATH = path;

const role = roleOf({ plateforme: platform, runtime: locations.runtime, env: process.env });
const rootOfTheStation = process.env.BRIGADE_STATION_DIR || join(dirname(pathConfiguration()), "station");
const fileOfSettingsOfTheStation = process.env.BRIGADE_STATION_SETTINGS || join(dirname(pathConfiguration()), "station-reglages.json");
process.env.BRIGADE_STATION_SETTINGS = fileOfSettingsOfTheStation;
let barReady = false;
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
let backgroundNotice: { title: string; body: string; seen: (shown: boolean) => void } | undefined;
const showTheBackgroundNotice = (title: string, body: string) =>
  new Promise<boolean>((seen) => {
    backgroundNotice = { title, body, seen };
    tell("avisDeFond", { title, body });
  });
const opens = (url: string | undefined) => (url === undefined ? Promise.resolve(false) : shell.openExternal(url).then(() => true, () => false));

let quitForUpdate = false;
const recordStep = recorderOfTimes(join(dirname(pathConfiguration()), "newcomer-times.jsonl"));
recordStep("first-opening");
const folderOfUpdate = join(dirname(pathConfiguration()), "mise-a-jour");
const quietOfFirstLaunch = quietUntil({ record: join(dirname(pathConfiguration()), "first-launch.json"), projectsFile: pathConfiguration(), now: Date.now() });
const installer = installerOfWorkstation({ plateforme: platform, ressources: process.resourcesPath, executable: process.execPath, pid: process.pid, dossier: folderOfUpdate });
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
const workstationOfTheOpinion = locations.facon === "installee" ? workstationOf(platform) : undefined;
let opinionOfVersion: Promise<OpinionOfVersion | undefined> = Promise.resolve(undefined);
const checkTheVersion = () => {
  if (workstationOfTheOpinion === undefined) return;
  const previous = opinionOfVersion;
  opinionOfVersion = searchOneUpdate({ version: app.getVersion(), poste: workstationOfTheOpinion }).then(async (opinion) => opinion ?? (await previous));
  void opinionOfVersion.then((opinion) => tell("avisDeVersion", opinion));
};
let verificationsOfVersion: ReturnType<typeof setInterval> | undefined;

const engineOfTheStation = () => engineOfSettings(fileOfSettingsOfTheStation);
const turns = openTurns();
const terminals = openTerminals({
  ouvrirPty: openPty,
  tours: turns.de,
  planDuSecond: (folder, args) => (passFirstRun(process.env, homedir()), { state: "ready", launch: engineOfTheStation().launchOfSecond(folder, args), missing: [], tools: [] }),
  souvenirs: memoriesInFile(join(dirname(pathConfiguration()), "shells.json")),
  node: locations.node,
  preparation: (project) => setTheSetup(join(dirname(pathConfiguration()), FOLDER_OF_SETUP), undefined, locations.node, undefined, project),
  gh: process.env.BRIGADE_GH_BIN || "gh",
  claude: engineOfTheStation().engineBinary(), moteur: engineOfTheStation,
  shell: shellHere.commande,
  argsDuShell: shellHere.args,
  persistantIci: persistentOn(platform),
  surSortie: (id, data) => tell("sortie", id, data),
  surEtat: (terminal) => tell("etat", terminal),
});

const cardConversations = openCardConversations({
  claude: engineOfTheStation().engineBinary(), moteur: engineOfTheStation,
  node: locations.node,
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

const callGitHub = clientGitHub({ jeton: tokenOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 10_000 }), envoyer: byFetch() });
const tokenOfGitLab = tokenOfGlab({ glab: process.env.BRIGADE_GLAB_BIN || "glab", delaiMs: 10_000 });
const callGitLab = clientGitLab({ jeton: tokenOfGitLab, envoyer: byFetch() });
const gitlab = gitlabClient({ token: tokenOfGitLab });
const hostOfProject = (project: Project, repository: string) => hostOfAnswers(codeHostOfFolder(project.dossier), repository, { lire: clientOfLabels.lire, ecrire: clientOfLabels.ecrire }, gitlab);
const repositoryOfProject = async (project: Project) => project.depot ?? (await repositoryOfTheOrigin(process.env.BRIGADE_GIT_BIN || "git", project.dossier)) ?? project.nom;
const memoriesOfRail = new Map<string, MemoryOfReads>();
const memoryOfRail = (repository: string): MemoryOfReads => memoriesOfRail.get(repository) ?? memoriesOfRail.set(repository, new Map()).get(repository)!;
const accountConnected = holdTheLogin(() => readTheAccountGitHub({ gh: process.env.BRIGADE_GH_BIN || "gh", env: process.env }));
const budgetGitHub = holdTheBudgetGitHub();
const callUnderBudget = budgetGitHub.appeler(callGitHub);
const quotaOfAccount = holdTheQuotaGitHub({ appeler: callGitHub });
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
  const kitchenHere = kitchens.cuisineDe(project);
  const split = readOne.lu && kitchenHere !== undefined ? await withTokensByRole(readOne, readTheTokensByTicket({ locale: kitchenHere.locale, project: project.nom, run: runTheTokensCommand })) : readOne;
  const withQuestion = split.lu ? await withTheDirectionQuestion(split, { secondOuvert: terminals.secondOuvert(project.nom), lire: (path) => hostOfProject(project, repository).file(path, project.base ?? null) }).catch(() => split) : split;
  const withQuota = withTheQuota(withQuestion.lu ? await withThePlayCardOf(project, repository, withQuestion).catch(() => withQuestion) : withQuestion, quota);
  return withQuota.lu ? { ...withQuota, ...(green === undefined ? {} : { mainVerte: green }), ...(images ? { imagesDesRevues: images } : {}) } : withQuota;
};
const titlesMerged = new Map<string, string[]>();
const withThePlayCardOf = async (project: Project, repository: string, readOne: ReadOfBoardOfRepository) => {
  const base = project.base ?? (await readClone(process.env.BRIGADE_GIT_BIN || "git", project.dossier)).base;
  if (base === null || base === undefined || readOne.lu === false) return readOne;
  const host = hostOfProject(project, repository);
  return withThePlayCard(readOne, {
    base,
    lire: (path) => host.file(path, base),
    head: () => host.branchHead(base),
    lastLaunched: () => player.lastLaunched(project.nom),
    mergedSince: async (last, head) => {
      const key = `${repository}|${base}|${last}|${head}`;
      const known = titlesMerged.get(key);
      if (known !== undefined) return known;
      const since = await player.committedAt(project.dossier, last);
      const titles = since === null ? [] : titlesMergedSince(await host.closedPulls(since), base, since);
      titlesMerged.set(key, titles);
      return titles;
    },
  });
};
const nameOfHostByRepository = new Map<string, ReturnType<typeof codeHostOfFolder>>();
const readOfGreen = readConditional(callUnderBudget, new Map());
const greenOfMain = holdTheGreenOfMain({ appeler: readOfGreen, hoteDe: (repository) => hostOfAnswers(nameOfHostByRepository.get(repository) ?? "github", repository, { lire: readOfGreen }, gitlab) });
const imagesOfReviews = holdTheReviewImages({ appeler: callUnderBudget });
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

const standby = openStandbyOfBoard({
  lire: boards.lire,
  surLecture: (reading) => {
    const shownOne = putAside(reading);
    const redraws = facts.attendre(shownOne);
    if (redraws !== undefined) tellTheFacts(redraws);
    tellTheHome(home.status(shownOne));
  },
});
const facts = holdFacts();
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

function look(seenOnes: Parameters<typeof standby.regarder>[0], commands: readonly string[], request: number): void {
  standby.regarder(seenOnes, commands, request);
  for (const redraws of facts.veiller(seenOnes.map(({ nom: name }) => name))) tellTheFacts(redraws);
  tellTheHome(home.veiller(seenOnes.map(({ nom: name }) => name)));
}

const removals = holdRemovals({
  chemin: pathConfiguration(),
  retirer: (name) => tracking.retirer(name),
});

const tracking = followConfiguration({
  chemin: pathConfiguration(),
  surChangement: (configuration, gone) => {
    tell("configuration", shownEntry(), gone.flatMap((name) => terminals.quitter(name)));
    tellTheHome(home.relire());
    setTheMenuBar();
    if (configuration.nonRelu === undefined && !configuration.projets.every(({ couleurs: colors }) => whole(colors))) tint();
    void looks.change(barOf(configuration.projets));
  },
});
const barOf = (list: readonly Project[]): OfTheBar[] => list.map(({ nom: name, depot: repository, couleurs: colors }) => ({ name, ...(repository === undefined ? {} : { repository }), ...(colors === undefined ? {} : { colors }) }));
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
function tint(): void {
  const refusal = tracking.colorer();
  if (refusal !== undefined) console.error(`brigade: the project colors could not be written — ${refusal}`);
}
const projects = () => tracking.configuration().projets;
const sharedProjects = followTheList({
  list: theSharedList,
  repositories: repositoriesOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delayMs: 15_000 }),
  now: Date.now,
});
const followTheSharedList = () => void sharedProjects.refresh().then((changed) => changed && tell("configuration", shownEntry(), []));
const shownEntry = () => ({ ...forTheBarOfFile(), ...withoutSharedBeforeFirst(withoutLateWhenQuiet(sharedProjects.view(projects()), quietOfFirstLaunch, Date.now()), projects().length) });
if (quietOfFirstLaunch !== null && Date.now() < quietOfFirstLaunch) setTimeout(() => tell("configuration", shownEntry(), []), quietOfFirstLaunch - Date.now() + 1000).unref();
const forTheBarOfFile = () => forTheBar(tracking.configuration(), readable, kitchens.ici, () => stationLocale?.tourne() === true, () => stationLocale?.redemarrage() ?? null, () => (role.role === "station" && stationLocale?.tourne() === true ? lineOfTheOlderKitchen(rootOfTheStation, versionOfRuntime(role.principal)) ?? null : null), () => stationLocale?.arretee() ?? null, (name) => (role.role === "station" && stationLocale?.tourne() === true ? lineOfTheRefusal(rootOfTheStation, name) ?? null : null));
const knownOne = (name: unknown) => projects().find((candidate) => candidate.nom === name);

const projectsOfStations = holdProjects({
  github: githubOfStations({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 }),
  stations: () => stations.vu()?.stations,
  depots: repositoriesOfChef({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 }),
  locale: () => (role.role === "station" ? localGist(rootOfTheStation) : null),
  surLecture: (seenOne) => {
    tell("projetsDesStations", seenOne);
  },
});
const stations = holdStations({
  versions: versionsInFile(join(dirname(pathConfiguration()), "versions-vues.json")),
  github: githubOfStations({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 }),
  surLecture: (seenOne) => {
    tell("stations", seenOne);
    void projectsOfStations.relire();
    void holdWhatProvidesThisComputer(seenOne);
  },
});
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
function project(name: unknown): Project {
  const finds = projects().find((candidate) => candidate.nom === name);
  if (finds === undefined || finds.refus !== undefined) throw new Error(`project without a space: ${String(name)}`);
  return finds;
}

ipcMain.handle("demarrage", () => ({ poste: { nom: nameOfWorkstation(), mac: isOneMac(platform) }, configuration: shownEntry(), palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, calibrage: { modeles: MODELS, efforts: EFFORTS }, stations: stations.vu(), projetsDesStations: projectsOfStations.vu(), accueil: home.vu(), miseAJour: update.vu() }));
ipcMain.handle("colorer", (_, name: unknown, role: unknown, color: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name).refus;
  const wantedOne = choice(role, color);
  return "refus" in wantedOne ? wantedOne.refus : tracking.changerCouleur(aims.nom, wantedOne.role, wantedOne.valeur);
});
ipcMain.handle("relancerLaStation", () => stationLocale?.relancer());
ipcMain.handle("changerBarreDeMenus", (_, active: unknown) => tracking.changerBarreDeMenus(active));
ipcMain.handle("changerSigle", (_, name: unknown, acronym: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? gone(name).refus : tracking.changerSigle(aims.nom, acronym);
});
ipcMain.handle("ranger", (_, name: unknown, rank: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name).refus;
  return typeof rank === "number" ? tracking.ranger(aims.nom, rank) : `nothing was done: “${String(rank)}” is not a place in the bar`;
});
const gone = (name: unknown) => ({ refus: `nothing was done: “${String(name)}” is no longer in the projects file` });
function whereServed(project: Project, repository: string): WhereServed {
  const here = role.role === "station" ? servedHere(rootOfTheStation, repository) : undefined;
  const ownGist = role.role === "station" ? localGist(rootOfTheStation) : null;
  const seen = stations.vu();
  return {
    ...(here === undefined ? {} : { here }),
    elsewhere: (seen?.stations ?? []).filter(({ id, projets }) => id !== ownGist && projets.includes(project.nom)).map(({ nom, machine }) => ({ nom, machine })),
    stationsRead: seen !== undefined && seen.sans === undefined,
  };
}
ipcMain.handle("retrait", async (_, name: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? undefined : removals.etat(aims, whereServed(aims, await repositoryOfProject(aims)));
});
ipcMain.handle("retirerDeLApp", async (_, name: unknown, stopHere: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name);
  const repository = await repositoryOfProject(aims);
  const where = whereServed(aims, repository);
  const refusal = await sharedProjects.remove(repository);
  return refusal === undefined ? removals.retirerDeLApp(aims, where, stopHere === true ? () => stopServingHere(rootOfTheStation, repository) : undefined) : { refus: `Not removed — ${refusal}` };
});
const player = playerInFile({ file: join(dirname(pathConfiguration()), "played.json"), git: process.env.BRIGADE_GIT_BIN || "git" });
ipcMain.handle("jouer", async (_, name: unknown) => {
  const known = project(name);
  const base = known.base ?? (await readClone(process.env.BRIGADE_GIT_BIN || "git", known.dossier)).base;
  return base === null || base === undefined ? { launched: false, reason: "the project declares no integration branch" } : player.launch({ nom: known.nom, dossier: known.dossier, base });
});
ipcMain.handle("espace", (_, name: unknown) => terminals.espace(project(name)));
ipcMain.handle("terminauxOuverts", () => terminals.ouverts());
ipcMain.handle("machines", (_, name: unknown) => {
  project(name);
  return machinesOf().map(({ id, titre: title }) => ({ id, titre: title }));
});
ipcMain.handle("shell", (_, name: unknown, machine: unknown) => {
  const aims = project(name);
  const chosenOne = machineChosen(machinesOf(), machine);
  return chosenOne === undefined ? { refus: `nothing was opened: “${String(machine)}” is not among the machines this project offers any more` } : terminals.ouvrir(aims, chosenOne.cible);
});
ipcMain.handle("fermerShell", (_, id: unknown) => (typeof id === "number" ? terminals.fermerShell(id) : { refus: "nothing was closed: no shell is named" }));
ipcMain.handle("demander", (_, name: unknown, ticket: unknown) => {
  const aims = project(name);
  if (typeof ticket !== "number") return undefined;
  const said = facts.attendu(aims.nom, ticket);
  const gives = said === undefined ? facts.ticket(aims.nom, ticket) : undefined;
  if (said === undefined && gives === undefined) return undefined;
  const written = said !== undefined ? requestOf(aims.nom, ticket, said.lignes, said.titre) : requestOnTheTicket(aims.nom, ticket, gives?.etat, gives?.titre);
  return "refus" in written ? written : terminals.inscrire(aims, written.demande, noteOfTheRequest);
});
ipcMain.handle("lireConversationDeCarte", (_, name: unknown, ticket: unknown) => (typeof name === "string" && typeof ticket === "number" ? cardConversations.lire(name, ticket) : { messages: [], enCours: false }));
ipcMain.handle("envoyerALaCarte", async (_, name: unknown, ticket: unknown, message: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined || typeof ticket !== "number") return { refus: "nothing was sent: the card names no ticket of a known project" };
  return cardConversations.envoyer(aims.nom, { depot: await repositoryOfProject(aims), numero: ticket, dossier: aims.dossier, ticketStore: ticketStoreOfFolder(aims.dossier) }, message);
});
ipcMain.handle("gestesDeFiche", (_, card: unknown) => actionsOfCard(card));
const settingsGh = () => ({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 });
ipcMain.handle("demanderAuSecond", (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? { refus: gone(name).refus } : askAtSecond((command) => terminals.inscrire(aims, command, noteOfTheQuestion), aims, ticket);
});
ipcMain.handle("passerAuSecond", (_, name: unknown, ticket: unknown, question: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { refus: gone(name).refus };
  const read = async (number: number) => discussionOfGitHub(settingsGh(), await repositoryOfProject(aims), number);
  return passAtSecond((message) => terminals.inscrire(aims, message, noteOfTheHandover), read, aims, ticket, question);
});
ipcMain.handle("passerLaDirectionAuSecond", (_, name: unknown, question: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { refus: gone(name).refus };
  if (typeof question !== "string" || question.trim() === "") return { refus: "nothing was written: the card has no question" };
  return terminals.inscrire(aims, messageToSecond(question), noteOfTheHandover);
});
ipcMain.handle("passerLaReponseDeJeuAuSecond", (_, name: unknown, commit: unknown, answer: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return { refus: gone(name).refus };
  if (typeof commit !== "string" || typeof answer !== "string" || answer.trim() === "") return { refus: "nothing was written: the card has no answer" };
  return terminals.inscrire(aims, messageOfPlayAnswer(commit, answer), noteOfTheHandover);
});
ipcMain.handle("lireTitre", (_, name: unknown, ticket: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return undefined;
  const address = facts.adresse(aims.nom, ticket);
  return address === undefined ? { sans: "the station gave no https address for this issue: the app has nothing to read" } : titleOf(settingsGh(), address);
});
ipcMain.handle("depotsDuChef", () => projectsOfStations.depots());
const readTheRepository = readOneRepository({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 30_000 });
ipcMain.handle("lireUnDepot", (_, repository: unknown) => readTheRepository(repository));
const glabSettings = { glab: glabHere, delaiMs: 30_000 };
const listOfGitLab = projectsOfChefOnGitLab(glabSettings);
const readTheProjectOnGitLab = readOneProjectOnGitLab(glabSettings);
ipcMain.handle("depotsGitLab", () => listOfGitLab().then((depots) => ({ depots }), (error: unknown) => ({ refus: `your projects could not be read on GitLab — ${error instanceof Error ? error.message : String(error)}` })));
ipcMain.handle("lireUnProjetGitLab", (_, path: unknown) => readTheProjectOnGitLab(path));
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
const withoutSandbox = () => (projectsOfStations.vu()?.projets ?? []).some((project) => project.onboarding?.sansBacASable === true && project.suiviPar?.id === projectsOfStations.vu()?.locale);
const lacksHere = lacksOfEngine(CODEX.engineBinary());
const settingsOfThisStation = () => readTheSettingsOfStation(fileOfSettingsOfTheStation, { clone: rootOfTheStation, worktrees: join(rootOfTheStation, "kitchen") }, withoutSandbox());
const enginesOfThisStation = () => {
  const settings = settingsOfThisStation();
  const chosen = "refus" in settings ? { engine: CLAUDE.id, endpoint: null } : settings;
  return { engine: chosen.engine, engines: { claude: claudeHere, env: process.env, endpointSaved: chosen.endpoint !== null, lacks: lacksHere } };
};
const engineOfThisStation = async () => {
  const { engine, engines } = enginesOfThisStation();
  return (await enginesHere(engines)).find((one) => one.id === engine);
};
ipcMain.handle("reglagesDeLaStation:lire", () => (role.role !== "station" ? { refus: "this device runs no station" } : shownSettings(settingsOfThisStation(), rootOfTheStation, lacksHere)));
ipcMain.handle("reglagesDeLaStation:ecrire", (_, change: unknown) => {
  const asked = typeof change === "object" && change !== null ? (change as Change) : {};
  return role.role !== "station" ? { refus: "this device runs no station" } : (rejectsWhatLacks(asked, lacksHere) ?? tryThenWrite(fileOfSettingsOfTheStation, asked));
});
ipcMain.handle("demenagerLaCuisine", (_, name: unknown, to: unknown) => projectsOfStations.demenager(name, to));
ipcMain.handle("autoriserSurGitHub", (_, url: unknown) => {
  return opens(typeof url === "string" && projectsOfStations.pages().includes(url) ? url : undefined);
});
const ghHere = process.env.BRIGADE_GH_BIN || "gh";
const ofRuntime = <M>(...path: string[]) => import(pathToFileURL(join(locations.runtime, "src", ...path)).href) as Promise<M>;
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
ipcMain.handle("preterGitLabAGit", () => lendTheGitLabSignInToGit({ git: process.env.BRIGADE_GIT_BIN || "git", glab: glabHere, env: process.env }));
ipcMain.handle("compteGitHub", async () => {
  const readOne = await readTheAccountGitHub({ gh: ghHere, env: process.env });
  if ("lien" in readOne && readOne.lien !== undefined) pagesOfFirst.add(readOne.lien);
  return readOne;
});
for (const page of PAGES_OF_PREREQUISITES) pagesOfFirst.add(page);
const loginOfClaude = holdLoginOfClaude({ claude: claudeHere, env: process.env });
ipcMain.handle("prerequis", async () => {
  const needsGlab = projects().some((project) => ticketStoreOfFolder(project.dossier) === "gitlab");
  const read = await checkThePrerequisites({ git: process.env.BRIGADE_GIT_BIN || "git", gh: ghHere, env: process.env, ...enginesOfThisStation(), ...(needsGlab ? { glab: process.env.BRIGADE_GLAB_BIN || "glab" } : {}) });
  recordPrerequisites(recordStep, read);
  return read;
});
ipcMain.handle("noterEtape", (_, step: unknown) => {
  if (step === "demo-offered" || step === "add-project-opened") recordStep(step);
});
ipcMain.handle("seConnecterAClaude", () => loginOfClaude());
const holdThePage = <T extends { link?: string }>(rendered: T): T => {
  if (rendered.link !== undefined) pagesOfFirst.add(rendered.link);
  return rendered;
};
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
  engineName: () => ENGINES_SHOWN.find((one) => one.id === enginesOfThisStation().engine)?.name ?? CLAUDE.id,
  connexionClaude: async () => connectionOfTheEngine((await engineOfThisStation())?.state),
});
ipcMain.handle("ouvrirDUneStation", async (_, name: unknown, repository: unknown, base: unknown, where: unknown) => {
  const { services, ticketsRepo } = (typeof where === "object" && where !== null ? where : {}) as { services?: unknown; ticketsRepo?: unknown };
  const picked = servicesOf(services as Record<string, unknown> | undefined);
  if (usesGitLab(picked)) await lendTheGitLabSignInToGit({ git: process.env.BRIGADE_GIT_BIN || "git", glab: glabHere, env: process.env }).catch(() => undefined);
  const opening = await openOneProjectOfAStation(name, repository, base, { services: picked, ticketsRepo });
  return opening.state === "failed" && "link" in opening ? holdThePage(opening) : opening;
});
ipcMain.handle("creerLaDemo", () => startTheDemo({ record: recordStep, create: createTheDemo, open: openOneProjectOfAStation, serve: serveThisHere }));
ipcMain.handle("suivreLaDemo", (_, repository: unknown, issue: unknown) => followTheDemo(String(repository), Number(issue)).then((followed) => (recordFollowed(recordStep, followed), followed)));
ipcMain.handle("fusionnerLaDemo", (_, repository: unknown, pr: unknown) => mergeTheDemo(String(repository), Number(pr)).then((merged) => (merged.state === "merged" && recordStep("pr-merged"), merged)));
ipcMain.handle("projetsServis", async () => {
  if (role.role !== "station") return undefined;
  const { projectsOfTheKitchen } = await ofRuntime<typeof import("../../runtime/src/shared/projects.ts")>("shared", "projects.ts");
  return { depots: projectsOfTheKitchen(rootOfTheStation).map(({ repo }) => repo) };
});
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
ipcMain.handle("servirUnProjet", async (_, repository: unknown, served: unknown) => {
  if (served !== true && role.role === "station") return { refus: "a project is given back to the box from its own Stations tab, not from this computer's list" };
  const rendered = await serveThisHere(repository);
  if ("depots" in rendered && typeof repository === "string") void stations.withdrawWanted(repository.trim()).catch(() => undefined);
  return rendered;
});
ipcMain.handle("cuireSurUneStation", async (_, name: unknown, to: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return gone(name);
  if (!canNameAKitchen(aims.nom)) return { refus: `“${aims.nom}” cannot name a project's folder on a station` };
  return stations.askToCook(String(to), { name: aims.nom, repo: await repositoryOfProject(aims), host: aims.code === "gitlab" ? "gitlab" : "github", ...(aims.ticketsDepot === undefined ? {} : { tickets: aims.ticketsDepot }), requestedAt: new Date().toISOString() });
});
ipcMain.handle("moteursDuProjet", (_, name: unknown) => {
  const aims = knownOne(name);
  const declared = aims === undefined ? { engines: undefined } : enginesDeclaredBy(aims.dossier);
  return "malformed" in declared ? [] : (declared.engines ?? null);
});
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
  clipboard.writeText(start.code);
  return { ...start, copie: true };
});
ipcMain.handle("ouvrirLaPage", (_, url: unknown) => {
  return opens(typeof url === "string" && (pagesOfFirst.has(url) || url === "https://github.com/new" || terminals.pagesDesOutils().has(url)) ? url : undefined);
});
const clientOfGitHubLabels = clientOfThePriority({ jeton: tokenOfGh({ gh: ghHere, delaiMs: 10_000 }), appeler: callGitHub, envoyer: sendByFetch() });
const clientOfGitLabLabels = clientOfThePriority({ jeton: tokenOfGitLab, appeler: callGitLab, envoyer: sendByFetch(), provider: "gitlab" });
const clientOfLabels = clientOfGitHubLabels;
const clientOfTickets = (project: Project) => (project.tickets === "gitlab" ? clientOfGitLabLabels : clientOfGitHubLabels);
const branchOfProject = (project: Project) => project.base ?? projectsOfStations.vu()?.projets.find(({ nom: name }) => name === project.nom)?.base ?? null;
const knowledgeOf = (name: unknown) => ({ nom: name, projet: knownOne(name), depotDe: repositoryOfProject, brancheDe: branchOfProject, client: clientOfLabels });
ipcMain.handle("reglagesDeLaCuisine", async (_, name: unknown) => {
  const project = knownOne(name);
  return shownKitchenSettings(await readTheKitchenSettingsOfProject({ ...knowledgeOf(name), fichier: (repository, path, branch) => (project === undefined ? githubHost(repository, clientOfLabels.lire) : hostOfProject(project, repository)).file(path, branch) }), endpointHosts(fileOfSettingsOfTheStation));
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
const proposalsOfSetting = new Set<string>();
const readsOfAgents: MemoryOfReads = new Map();
const linksOfAgents = new Set<string>();
ipcMain.handle("agentsAtWork", async (_, name: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) throw new Error(`${String(name)} is no longer in the projects file`);
  const read = await readTheAgents({ station: hostname(), cooksHere: kitchens.cuisineDe(aims) !== undefined, board: () => boards.lire(aims), repository: await repositoryOfProject(aims), call: readConditional(aims.tickets === "gitlab" ? callGitLab : callUnderBudget, readsOfAgents), provider: providerOf(aims.tickets), now: Date.now, closerSaid: () => closerSaid(rootOfTheStation, aims.nom) });
  for (const { now, actions } of read.agents) for (const { url } of [...now, ...actions]) if (URL.parse(url)?.protocol === "https:") linksOfAgents.add(url);
  return read;
});
ipcMain.handle("tokensOfProject", (_, name: unknown) => {
  const aims = knownOne(name);
  return aims === undefined ? { sans: `${String(name)} is no longer in the projects file` } : readTheTokensOfProject({ locale: kitchens.cuisineDe(aims)?.locale, project: aims.nom, run: runTheTokensCommand });
});
ipcMain.handle("openAgentLink", (_, url: unknown) => opens(typeof url === "string" && linksOfAgents.has(url) ? url : undefined));
ipcMain.handle("lireUnFichierDuProjet", (_, name: unknown, path: unknown) => readInTheProject(knownOne(name), path));
ipcMain.handle("ecrireUnFichierDuProjet", (_, name: unknown, path: unknown, text: unknown) => writeInTheProject(knownOne(name), path, text));
ipcMain.handle("ouvrirLaProposition", (_, url: unknown) => {
  return opens(typeof url === "string" && proposalsOfSetting.has(url) ? url : undefined);
});
ipcMain.handle("miseAJour", () => update.vu());
ipcMain.handle("installerMiseAJour", () => update.installerMaintenant());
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
ipcMain.handle("repondreCarte", async (_, name: unknown, ticket: unknown, answer: unknown) => {
  const aims = knownOne(name);
  if (aims === undefined) return undefined;
  const chef = facts.chef(aims.nom, ticket);
  if (chef === undefined) return { refus: WITHOUT_DONE.carte, detail: "" };
  const rendered = await answerOnGithub({ depot: await repositoryOfProject(aims), ticket, chef, reponse: answer, client: clientOfTickets(aims) });
  if ("repondue" in rendered) boards.oublier();
  return rendered;
});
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
ipcMain.handle("ouvrirLectureSeule", (_, name: unknown, page: unknown) => {
  return opens(knownOne(name) === undefined ? undefined : pageOfFacts(boards.dernier(name)?.faits, page));
});
ipcMain.on("regarder", (_, name: unknown, request: number) => ((nameOfOpen = name), look(projects().filter((candidate) => candidate.nom === name), ["status"], request)));
ipcMain.on("tous", (_, request: number) => ((nameOfOpen = null), look(projects(), ["status"], request)));
ipcMain.on("faits", (_, request: number) => {
  facts.oublier();
  tellTheHome(home.oublier());
  factsWatch.regarder(projects(), [COMMAND], request);
});
ipcMain.on("relireBox", (_, request: number) => {
  boards.oublier();
  factsWatch.regarder(projects(), [COMMAND], request);
});
ipcMain.handle("ouvrirIssue", (_, name: unknown, ticket: unknown) => opens(facts.adresse(name, ticket)));
ipcMain.handle("ouvrirPr", (_, name: unknown, ticket: unknown) => opens(facts.pr(name, ticket)));
ipcMain.on("ecrire", (_, id: number, data: string) => terminals.ecrire(id, data));
ipcMain.on("redimensionner", (_, id: number, columns: number, lines: number) => terminals.redimensionner(id, columns, lines));
ipcMain.on("scroll", (_, id: number, lines: number) => terminals.scroll(id, lines));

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
app.on("browser-window-focus", () => {
  tracking.relire();
});

if (platform === "win32") app.setAppUserModelId(process.execPath);

void app.whenReady().then(() => {
  if (installedAtLaunch) return app.quit();
  const icon = join(import.meta.dirname, "..", "packaging", "icones", "Brigade-1024.png");
  const iconDock = join(import.meta.dirname, "..", "packaging", "icones", "Brigade-dock-1024.png");
  const iconWindows = app.isPackaged ? join(dirname(process.execPath), "Brigade.ico") : icon;
  if (isOneMac(platform) && !app.isPackaged) setTheIconOfDock(iconDock, (path) => app.dock?.setIcon(path));
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuOfTheApp((url) => shell.openExternal(url), isOneMac(platform))));
  window = new BrowserWindow({
    ...(platform === "win32" ? { icon: iconWindows } : {}),
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 400,
    title: "brigade",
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
  console.error(`brigade: the window could not be shown — ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  dialog.showErrorBox("brigade could not start", `Brigade could not show its window, so quit it and open it again, and if it still does not show, download it again from ${RELEASES_URL} and reinstall it.`);
  app.quit();
});
