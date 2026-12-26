// Le pont entre la vue et le process principal : rien que ces gestes. La
// vue n'a ni Node ni accès aux fichiers.
const { contextBridge, ipcRenderer } = require("electron");

// Le constat d'un dépôt, ou son refus (`{ refus }`) changé en rejet : sa phrase en est le message, sans le préfixe
// qu'Electron met à une erreur levée de l'autre côté.
/**
 * @param {import("./vue/addition-project/installation-of-repository.js").StateOfRepository | { refus: string }} rendered
 * @returns {Promise<import("./vue/addition-project/installation-of-repository.js").StateOfRepository>}
 */
const findingOrRejection = (rendered) => ("refus" in rendered ? Promise.reject(new Error(String(rendered.refus))) : Promise.resolve(rendered));

/** @type {import("./vue/bridge.d.ts").Bridge} */
const bridge = {
  demarrage: () => ipcRenderer.invoke("demarrage"),
  colorer: (project, role, color) => ipcRenderer.invoke("colorer", project, role, color),
  changerSigle: (project, acronym) => ipcRenderer.invoke("changerSigle", project, acronym),
  relancerLaStation: () => ipcRenderer.invoke("relancerLaStation"),
  iconeDeFond: () => ipcRenderer.invoke("iconeDeFond"),
  changerBarreDeMenus: (active) => ipcRenderer.invoke("changerBarreDeMenus", active),
  ranger: (project, rank) => ipcRenderer.invoke("ranger", project, rank),
  retrait: (project) => ipcRenderer.invoke("retrait", project),
  retirerDeLApp: (project) => ipcRenderer.invoke("retirerDeLApp", project),
  espace: (project) => ipcRenderer.invoke("espace", project),
  terminauxOuverts: () => ipcRenderer.invoke("terminauxOuverts"),
  machines: (project) => ipcRenderer.invoke("machines", project),
  shell: (project, machine) => ipcRenderer.invoke("shell", project, machine),
  fermerShell: (id) => ipcRenderer.invoke("fermerShell", id),
  demander: (project, ticket) => ipcRenderer.invoke("demander", project, ticket),
  gestesDeFiche: (card) => ipcRenderer.invoke("gestesDeFiche", card),
  demanderAuSecond: (project, ticket) => ipcRenderer.invoke("demanderAuSecond", project, ticket),
  passerAuSecond: (project, ticket, question) => ipcRenderer.invoke("passerAuSecond", project, ticket, question),
  passerLaDirectionAuSecond: (project, question) => ipcRenderer.invoke("passerLaDirectionAuSecond", project, question),
  lireDetailsDeFiche: (project, ticket, pr, card) => ipcRenderer.invoke("lireDetailsDeFiche", project, ticket, pr, card),
  lireTitre: (project, ticket) => ipcRenderer.invoke("lireTitre", project, ticket),
  relireBox: (request) => ipcRenderer.send("relireBox", request),
    // La mise à jour de l'app installée (update/state.ts) : `miseAJour` rend son état, `verifierMiseAJour` relit le flux et rend l'état qui en sort,
    // `installerMiseAJour` installe et relance l'app (rien n'est rendu) ou rend `{ refus }`. Chaque changement arrive par `surMiseAJour`.
  miseAJour: () => ipcRenderer.invoke("miseAJour"),
  // The shared list's first preparation (shared-list/migration.ts): the plan to confirm, or nothing.
  migration: () => ipcRenderer.invoke("migration"),
  migrationConfirmee: () => ipcRenderer.invoke("migrationConfirmee"),
  migrationAnnulee: () => ipcRenderer.invoke("migrationAnnulee"),
  installerMiseAJour: () => ipcRenderer.invoke("installerMiseAJour"),
  // La ligne d'une version plus haute (update/opinion.ts) : le dernier avis — la dernière version,
  // celle qui tourne, le lien direct du paquet de ce poste, le premier lancement — ou rien ; chaque vérification suivante
  // par `surAvisDeVersion`. `telechargerVersion` ouvre ce lien dans le navigateur. Rien ne l'écarte.
  avisDeVersion: () => ipcRenderer.invoke("avisDeVersion"),
  avisDeFond: () => ipcRenderer.invoke("avisDeFond"),
  avisDeFondVu: () => ipcRenderer.invoke("avisDeFondVu"),
  surAvisDeFond: (receive) => void ipcRenderer.on("avisDeFond", (_, notice) => receive(notice)),
  finDuSilence: () => ipcRenderer.invoke("finDuSilence"),
  surAvisDeVersion: (receive) => void ipcRenderer.on("avisDeVersion", (_, opinion) => receive(opinion)),
  telechargerVersion: (url) => ipcRenderer.invoke("telechargerVersion", url),
  depotsDuChef: () => ipcRenderer.invoke("depotsDuChef"),
  lireUnDepot: (repository) => ipcRenderer.invoke("lireUnDepot", repository),
  depotsGitLab: () => ipcRenderer.invoke("depotsGitLab"),
  lireUnProjetGitLab: (path) => ipcRenderer.invoke("lireUnProjetGitLab", path),
  // Le dépôt choisi dans « Add a project » est-il prêt pour brigade, puis sa préparation : le constat
  // `{ ready, missingBindings, missingLabels }`, ou un rejet dont le message est la phrase du refus.
  checkRepoSetup: (repo) => ipcRenderer.invoke("checkRepoSetup", repo).then(findingOrRejection),
  runRepoSetup: (repo) => ipcRenderer.invoke("runRepoSetup", repo).then(findingOrRejection),
  dossiersDeLaStation: (name) => ipcRenderer.invoke("dossiersDeLaStation", name),
  lireReglagesDeLaStation: () => ipcRenderer.invoke("reglagesDeLaStation:lire"),
  ecrireReglagesDeLaStation: (change) => ipcRenderer.invoke("reglagesDeLaStation:ecrire", change),
  demenagerLaCuisine: (name, to) => ipcRenderer.invoke("demenagerLaCuisine", name, to),
  autoriserSurGitHub: (url) => ipcRenderer.invoke("autoriserSurGitHub", url),
  agentsAtWork: (project) => ipcRenderer.invoke("agentsAtWork", project),
  openAgentLink: (url) => ipcRenderer.invoke("openAgentLink", url),
  // La fiche du projet, sous Settings : lue et écrite dans le dossier du projet (card-project/card-project-folder.ts).
  lireUnFichierDuProjet: (project, path) => ipcRenderer.invoke("lireUnFichierDuProjet", project, path),
  ecrireUnFichierDuProjet: (project, path, text) => ipcRenderer.invoke("ecrireUnFichierDuProjet", project, path, text),
  // Les plafonds de durée du projet, sur Kitchen > Health : lus et écrits dans son dépôt, sur GitHub.
  // Le closer du projet, sur Kitchen > Health : ses passes, ses vérifications en plus et ses réglages, sur GitHub.
  reglagesDeLaCuisine: (project) => ipcRenderer.invoke("reglagesDeLaCuisine", project),
  changerUnReglageDeLaCuisine: (project, change) => ipcRenderer.invoke("changerUnReglageDeLaCuisine", project, change),
  savoirDuProjet: (project) => ipcRenderer.invoke("savoirDuProjet", project),
  changerLeSavoir: (project, change) => ipcRenderer.invoke("changerLeSavoir", project, change),
  ouvrirLaProposition: (url) => ipcRenderer.invoke("ouvrirLaProposition", url),
  // Les GitHub Apps de la station de cet ordinateur : ce qu'elle en a, et en ranger une — jamais la clé en retour.
  // Les projets que la station de cet ordinateur sert : sa liste, et un projet ajouté ou retiré.
  projetsServis: () => ipcRenderer.invoke("projetsServis"),
  servirUnProjet: (repository, served) => ipcRenderer.invoke("servirUnProjet", repository, served),
  // Un projet ouvert d'un clic — chaque étape de sa copie arrive par `surOuverture` — ; la connexion à
  // GitHub, dont la fin arrive par `surConnexionGitHub` ; une page qu'un échec a nommée.
  // The two steps of the newcomer path only the view knows (newcomer-times.ts).
  noterEtape: (step) => ipcRenderer.invoke("noterEtape", step),
  creerLaDemo: () => ipcRenderer.invoke("creerLaDemo"),
  suivreLaDemo: (repository, issue) => ipcRenderer.invoke("suivreLaDemo", repository, issue),
  fusionnerLaDemo: (repository, pr) => ipcRenderer.invoke("fusionnerLaDemo", repository, pr),
  ouvrirDUneStation: (name, repository, base, where) => ipcRenderer.invoke("ouvrirDUneStation", name, repository, base, where),
  seConnecterAGitHub: () => ipcRenderer.invoke("seConnecterAGitHub"),
  // Le compte GitHub de cet ordinateur, que dit l'étape du compte du parcours d'ajout.
  compteGitHub: () => ipcRenderer.invoke("compteGitHub"),
  // GitLab (gitlab.com), by the `glab` of this computer: same shapes as GitHub's (connection-gitlab.ts).
  seConnecterAGitLab: () => ipcRenderer.invoke("seConnecterAGitLab"),
  compteGitLab: () => ipcRenderer.invoke("compteGitLab"),
  preterGitLabAGit: () => ipcRenderer.invoke("preterGitLabAGit"),
  // L'état de `git`, `gh` et `claude` d'un coup, avec le geste de chaque pièce qui manque (prerequisites.ts), et le login de
  // Claude Code que l'app lance elle-même.
  prerequis: () => ipcRenderer.invoke("prerequis"),
  seConnecterAClaude: () => ipcRenderer.invoke("seConnecterAClaude"),
  ouvrirLaPage: (url) => ipcRenderer.invoke("ouvrirLaPage", url),
  // Les stations enregistrées sous le compte GitHub du chef, et les projets que chacune sert, écrits dans
  // son gist.
  repondreCarte: (project, ticket, answer) => ipcRenderer.invoke("repondreCarte", project, ticket, answer),
  readDesign: (project, ticket) => ipcRenderer.invoke("readDesign", project, ticket),
  answerDesign: (project, ticket, answer) => ipcRenderer.invoke("answerDesign", project, ticket, answer),
  readLook: (project, ticket) => ipcRenderer.invoke("readLook", project, ticket),
  dismissLook: (project, ticket) => ipcRenderer.invoke("dismissLook", project, ticket),
  remarkOnLook: (project, ticket, remark) => ipcRenderer.invoke("remarkOnLook", project, ticket, remark),
  ouvrirLectureSeule: (project, page) => ipcRenderer.invoke("ouvrirLectureSeule", project, page),
  regarder: (project, request) => ipcRenderer.send("regarder", project, request),
  tous: (request) => ipcRenderer.send("tous", request),
  faits: (request) => ipcRenderer.send("faits", request),
  ouvrirIssue: (project, ticket) => ipcRenderer.invoke("ouvrirIssue", project, ticket),
  ouvrirPr: (project, ticket) => ipcRenderer.invoke("ouvrirPr", project, ticket),
  lireConversationDeCarte: (project, ticket) => ipcRenderer.invoke("lireConversationDeCarte", project, ticket),
  envoyerALaCarte: (project, ticket, message) => ipcRenderer.invoke("envoyerALaCarte", project, ticket, message),
  surConversationDeCarte: (receive) => void ipcRenderer.on("conversationDeCarte", (_, project, ticket, conversation) => receive(project, ticket, conversation)),
  ecrire: (id, data) => ipcRenderer.send("ecrire", id, data),
  redimensionner: (id, columns, lines) => ipcRenderer.send("redimensionner", id, columns, lines),
  scroll: (id, lines) => ipcRenderer.send("scroll", id, lines),
  surSortie: (receive) => void ipcRenderer.on("sortie", (_, id, data) => receive(id, data)),
  surEtat: (receive) => void ipcRenderer.on("etat", (_, terminal) => receive(terminal)),
  surFaits: (receive) => void ipcRenderer.on("faits", (_, receivedOne) => receive(receivedOne)),
  // Une question cliquée dans le menu de la barre des menus (menu-bar.ts) : sa carte s'ouvre.
  surOuvrirProjet: (receive) => void ipcRenderer.on("ouvrirProjet", (_, project) => receive(project)),
  surOuvrirCarte: (receive) => void ipcRenderer.on("ouvrirCarte", (_, project, ticket) => receive(project, ticket)),
  surMiseAJour: (receive) => void ipcRenderer.on("miseAJour", (_, state) => receive(state)),
  surStations: (receive) => void ipcRenderer.on("stations", (_, seenOne) => receive(seenOne)),
  surProjetsDesStations: (receive) => void ipcRenderer.on("projetsDesStations", (_, seenOne) => receive(seenOne)),
  surAccueil: (receive) => void ipcRenderer.on("accueil", (_, seenOne) => receive(seenOne)),
  surOuverture: (receive) => void ipcRenderer.on("ouverture", (_, repository, step) => receive(repository, step)),
  surConnexionGitHub: (receive) => void ipcRenderer.on("connexionGitHub", (_, end) => receive(end)),
  surConnexionGitLab: (receive) => void ipcRenderer.on("connexionGitLab", (_, end) => receive(end)),
  surConfiguration: (receive) => void ipcRenderer.on("configuration", (_, configuration, closed) => receive(configuration, closed)),
};
contextBridge.exposeInMainWorld("brigade", bridge);
