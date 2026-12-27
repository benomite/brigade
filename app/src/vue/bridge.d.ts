// Ce que le process principal offre à la vue (preload.cjs).
import type { Home } from "../home.ts";
import type { Shown } from "../bar.ts";
import type { PALETTE, Role } from "../colors.ts";
import type { Drawable } from "../facts.ts";
import type { Heading } from "../tabs.ts";
import type { StateOfUpdate } from "../update/state.ts";
import type { Opinion as OpinionOfVersion } from "../update/opinion.ts";
import type { Opinion, Removal } from "../removal.ts";
import type { RepositoryOfChef } from "../account/projects/github.ts";
import type { Move, EFFORTS, MODELS, SeenOfProjects } from "../projects/projects.ts";
import type { SeenOfStations } from "../stations/stations.ts";
import type { Open, Terminal } from "../terminals.ts";
import type { AccountGitLab, StartOfGitLab, EndOfGitLab } from "../account/connection-gitlab.ts";
import type { AccountGitHub, StartOfConnection, EndOfConnection } from "../account/connection-github.ts";
import type { Opening, Progress } from "../first-launch.ts";
import type { Conversation, Sent } from "../card-conversations.ts";
import type { SecondOfPhone } from "../../../runtime/src/shared/second-of-phone.ts";
import type { Offered } from "../../../runtime/src/shared/conversation.ts";
export type Bridge = {
  // `poste` : le nom que l'écran donne à cet ordinateur (« this Mac », « this PC »), et s'il est un Mac — les raccourcis du terminal en dépendent.
  demarrage(): Promise<{ poste?: { nom: string; mac: boolean }; configuration: Shown; palette: typeof PALETTE; exemple: string; rubriques: readonly Heading[]; calibrage: { modeles: typeof MODELS; efforts: typeof EFFORTS }; stations?: SeenOfStations; projetsDesStations?: SeenOfProjects; accueil?: Home; miseAJour?: StateOfUpdate; telephone?: Phone }>;
  // Change la couleur d'onglet ou d'accent d'un projet, par le nom d'une couleur de la palette ou une couleur libre `#rrggbb` (colors.ts). Rend la raison, si elle ne l'a pas été. Écrite, elle arrive par `surConfiguration`.
  colorer(project: string, role: Role, color: string): Promise<string | undefined>;
  // Change le sigle d'un projet, celui de sa case dans la barre (acronym.ts) — `null` le rend à celui que l'app tire de son nom. Rend la raison, s'il ne l'a pas été. Écrit, il arrive par `surConfiguration`.
  changerSigle(project: string, acronym: string | null): Promise<string | undefined>;
  // Montre ou retire l'état de la cuisine de la barre des menus du Mac, de la zone de notification de Windows (menu-bar.ts). Rend la raison, si rien n'a été écrit. Écrit, il arrive par `surConfiguration`. Pas sur le téléphone.
  changerBarreDeMenus?(active: boolean): Promise<string | undefined>;
  iconeDeFond?(): Promise<string>;
  // « Start it again » : un essai de plus pour la station de cet ordinateur, quand l'app a cessé de la relancer. Rend la raison, s'il rate.
  relancerLaStation?(): Promise<string | undefined>;
  // Range un projet à la place `rang` de la barre, comptée depuis zéro parmi les projets : les autres se décalent. Rend la raison, s'il ne l'a pas été. Rangé, le nouvel ordre arrive par `surConfiguration`.
  ranger(project: string, rank: number): Promise<string | undefined>;
  // Les deux gestes qui retirent un projet, prêts à poser — rien, pour un projet qui a quitté le fichier.
  retrait(project: string): Promise<Removal | undefined>;
  // Retire le projet du fichier des projets, et rien d'autre : rien ne part vers sa box. Rend l'avis à montrer — ou pourquoi il n'est pas retiré. Retiré, il part par `surConfiguration`.
  retirerDeLApp(project: string): Promise<{ avis: Opinion } | { refus: string }>;
  espace(project: string): Promise<Terminal[]>;
  // Tous les terminaux ouverts, de tous les projets, et ce que chacun a écrit : une vue rechargée les retrouve, sans rien relancer. Un pont qui n'en tient pas (le téléphone) ne le porte pas.
  terminauxOuverts?(): Promise<Open[]>;
  // « + shell » : les machines où un shell persistant peut s'ouvrir — ce poste, la box, les stations.
  machines(project: string): Promise<{ id: string; titre: string }[]>;
  // Un shell persistant sur la machine choisie, par son identifiant — ou pourquoi rien ne s'est ouvert.
  shell(project: string, machine: string): Promise<Terminal | { refus: string }>;
  // Ferme un shell pour de bon : sa session est détruite — ou la raison, quand elle n'a pas pu l'être.
  fermerShell(id: number): Promise<{ ferme: true } | { refus: string }>;
  // Une carte de T'attend (request.ts) : une demande en prose est écrite dans le second, sans Entrée, et le second est affiché. La vue nomme le projet et le ticket ; la phrase vient de ce que le bloc `attend` en dit. Rien pour un ticket que le bloc ne nomme pas.
  demander(project: string, ticket: number): Promise<Terminal | { refus: string } | undefined>;
  // Les gestes de la fiche de cette carte, à cet instant, chacun avec son prix (card-actions.ts) : ceux qui tranchent ce qu'on attend du chef, puis ceux que la table du chef permet pour son état, et dont l'action est branchée.
  gestesDeFiche(card: { ticket: number; etat?: string; ouvrable: boolean; attendu: boolean; pr?: boolean }): Promise<import("../card-actions.ts").Proposes[]>;
  demanderAuSecond(project: string, ticket: number): Promise<Terminal | { refus: string }>;
  // Passe une carte de TODO au second (handover-second.ts) : son numéro, sa question — nulle, « no question found » —, et ce que son issue dit, écrits dans le second du projet sans Entrée.
  passerAuSecond(project: string, ticket: number, question: string | null): Promise<Terminal | { refus: string }>;
  // The long-term question card: its question written in the second, without Enter (board/direction-card.ts).
  passerLaDirectionAuSecond(project: string, question: string): Promise<Terminal | { refus: string }>;
  // Le titre d'une issue que la box ne donne pas, lu par le `gh` du poste à l'adresse que la box a rendue. What a ticket's sheet reads on GitHub when it opens (details-github.ts): history, what it asks, what was done.
  lireDetailsDeFiche(project: string, ticket: number, pr: number | null, card: import("../details-github.ts").CardKey): Promise<import("../details-github.ts").Details>;
  lireTitre(project: string, ticket: number): Promise<import("../question.ts").Title | undefined>;
  // « réessayer maintenant » : les lectures de la box repartent tout de suite, au lieu d'attendre leur tour.
  relireBox(request: number): void;
    // La mise à jour de l'app installée (update/state.ts) : l'état (`inactive`, `verification`, `a-jour`, `disponible`, `telechargement`, `prete`, `installation`, `erreur`) et ses deux gestes. Le dernier état d'avant le démarrage de la vue est dans `demarrage`, chaque changement par `surMiseAJour`.
  miseAJour(): Promise<StateOfUpdate>;
  migration(): Promise<import("../shared-list/migration.ts").Plan | null>;
  migrationConfirmee(): Promise<{ refus: string } | undefined>;
  migrationAnnulee(): Promise<void>;
  // « Installer maintenant » : télécharge la nouvelle version si ce n'est pas fait, l'installe et relance l'app sur elle — rien n'est rendu, elle se ferme —, ou dit pourquoi elle reste sur sa version.
  installerMiseAJour(): Promise<{ refus: string } | undefined>;
    // La ligne d'une version plus haute (update/opinion.ts) : la plus haute version publiée, celle qui tourne, le lien du paquet de ce poste et le premier lancement — ou rien (à jour, ou lancée depuis le dépôt). `avisDeVersion` rend la dernière vérification, `surAvisDeVersion` les suivantes ; `telechargerVersion` ouvre le lien de l'avis rendu, et lui seul.
  avisDeVersion(): Promise<OpinionOfVersion | undefined>;
  surAvisDeVersion(receive: (opinion: OpinionOfVersion | undefined) => void): void;
  telechargerVersion(url: string): Promise<boolean>;
  avisDeFond?(): Promise<{ title: string; body: string } | undefined>;
  avisDeFondVu?(): Promise<void>;
  surAvisDeFond?(receive: (notice: { title: string; body: string }) => void): void;
  // The end (epoch ms) of the quiet first minutes of a fresh install, when no update banner shows; null otherwise.
  finDuSilence?(): Promise<number | null>;
  // L'app Android seule : la liste des projets vient d'être lue sur GitHub, ou ne l'a pas été — `liste` dit laquelle. Les projets eux-mêmes arrivent par `surConfiguration`.
  surTelephone?(receive: (phone: Phone) => void): void;
  // The phone's Second screen: the project whose screen is shown (nothing: it is left), the chef's message sent to the channel, what the channel says of a project, and a link of an answer opened in the phone's browser.
  regarderLeSecond?(project: string | undefined): Promise<void>;
  envoyerAuSecond?(project: string, text: string, pieces?: Offered[]): Promise<SecondOfPhone>;
  surSecond?(receive: (project: string, second: SecondOfPhone) => void): void;
  ouvrirLeLien?(url: string): Promise<boolean>;
  // Le chef a touché la notification d'une carte de TODO sur le téléphone, ou cliqué une question dans le menu de la barre des menus sur un ordinateur — sa fiche s'ouvre.
  surOuvrirCarte?(receive: (project: string, ticket: number) => void): void;
  // GitHub refuse la connexion de ce téléphone : le pont efface son jeton, et la vue revient à la connexion à GitHub.
  oublierLeTelephone?(): Promise<void>;
  // « Add a project » : les dépôts que le `gh` du poste peut lire, chacun avec sa branche par défaut — ou pourquoi ils ne sont pas lus.
  depotsDuChef(): Promise<{ depots: RepositoryOfChef[] } | { refus: string }>;
  // Un dépôt quelconque lu par son nom `owner/repo` (public et pas au chef compris) : sa branche par défaut, ou le refus en une phrase.
  lireUnDepot(repository: string): Promise<RepositoryOfChef | { refus: string }>;
  // The same on gitlab.com, by the `glab` of this computer: the projects of the chef, and one project read by its path `group/project`.
  depotsGitLab?(): Promise<{ depots: RepositoryOfChef[] } | { refus: string }>;
  lireUnProjetGitLab?(path: string): Promise<RepositoryOfChef | { refus: string }>;
  // Le dépôt choisi dans le parcours d'ajout est-il prêt pour brigade — ses bindings, ses labels (contrat du runtime, joué sur la copie locale du dépôt) ; puis sa préparation, qui rend la même forme ou rejette avec sa raison en une phrase.
  checkRepoSetup(repo: string): Promise<import("./addition-project/installation-of-repository.js").StateOfRepository>;
  runRepoSetup(repo: string): Promise<import("./addition-project/installation-of-repository.js").StateOfRepository>;
  // Les dossiers de la station de cet ordinateur pour un projet : son clone, les worktrees de ses cooks — ou pourquoi ils ne se lisent pas. Absent d'un pont qui n'en a pas (le téléphone).
  dossiersDeLaStation?(name: string): Promise<import("../projects/projects.ts").FoldersOfTheStation>;
  // Les dossiers et la porte réseau de la station de cet ordinateur : lus, et changés depuis sa page.
  lireReglagesDeLaStation?(): Promise<import("../settings-of-the-station.ts").SettingsShown | import("../settings-of-the-station.ts").Refusal>;
  ecrireReglagesDeLaStation?(change: import("../settings-of-the-station.ts").Change): Promise<{ fait: string } | import("../settings-of-the-station.ts").Refusal>;
  // Déménage la cuisine d'un projet vers une station appairée — son gist (projects/move.ts).
  demenagerLaCuisine(name: string, to: string): Promise<Move>;
  // Ouvre dans le navigateur une page où autoriser brigade sur GitHub — une de celles qu'une station a publiées —, ou une page que le parcours d'un projet neuf montre : son geste, son ticket de préparation, sa PR.
  autoriserSurGitHub(url: string): Promise<boolean>;
  ouvrirLaProposition(url: string): Promise<boolean>;
  // La fiche du projet, sous Settings : un fichier du projet, le chemin relatif à son dossier — seul `.brigade/fiche-projet.json` (card-project/card-project-folder.ts). `null` : il n'y est pas. Optionnels : un pont qui ne les porte pas (le téléphone) ne montre pas la section.
  lireUnFichierDuProjet?(project: string, path: string): Promise<string | null>;
  ecrireUnFichierDuProjet?(project: string, path: string, text: string): Promise<void>;
  reglagesDeLaCuisine?(project: string): Promise<import("../../../runtime/src/shared/kitchen-settings-of-project.ts").ShownSettings>;
  changerUnReglageDeLaCuisine?(project: string, change: { key: string; value: string | string[] }): Promise<{ propose: string; key: string; pr: string; numero: number } | { refus: string; detail?: string }>;
  savoirDuProjet(project: string): Promise<import("./know-how/know-how-github.ts").ReadOfKnowledge>;
  changerLeSavoir(project: string, change: import("./know-how/know-how-github.ts").ChangeOfKnowledge): Promise<import("./know-how/know-how-github.ts").RenderedOfKnowledge>;
  // Les projets que la station de cet ordinateur sert sur GitHub seul (projets-servis/) : la liste qu'elle tient, et un projet ajouté ou retiré — chaque écriture rend la liste écrite. Absents, ou rien de rendu : pas de station.
  projetsServis?(): Promise<import("./projects-served/projects-served.js").ReadOfProjectsServed | undefined>;
  servirUnProjet?(repository: string, served: boolean): Promise<import("./projects-served/projects-served.js").ReadOfProjectsServed>;
  // Ouvre un projet qu'une station porte, ou un dépôt choisi dans « Add a project », sans dossier à choisir : sa copie reprise ou clonée par le runtime, puis le projet ajouté au fichier des projets — il arrive par `surConfiguration` —, ou pourquoi il ne l'est pas. `base` : la branche par défaut que GitHub a donnée du dépôt, sa branche d'intégration.
  noterEtape?(step: "demo-offered" | "add-project-opened"): Promise<void>;
  creerLaDemo?(): Promise<import("./demo/demo.js").Created>;
  suivreLaDemo?(repository: string, issue: number): Promise<Followed>;
  fusionnerLaDemo?(repository: string, pr: number): Promise<{ state: "merged" } | { state: "failed"; reason: string }>;
  // `where`: the services picked (tickets and code, GitHub or GitLab each) and the tickets' project when it is not `repository`.
  ouvrirDUneStation?(name: string, repository: string, base?: string, where?: { services: import("./addition-project/services.js").Services; ticketsRepo?: string }): Promise<Opening>;
  // Lance la connexion à GitHub par le `gh` de cet ordinateur : rend le code à taper et sa page, déjà ouverte — ou pourquoi rien n'est parti. Sa fin arrive par `surConnexionGitHub`. Sur le téléphone, le pont la mène lui-même avec GitHub, sans station : le jeton qu'elle rend reste dans son coffre, et la vue ne le voit jamais.
  seConnecterAGitHub?(): Promise<StartOfConnection>;
  // Le compte GitHub que le `gh` de cet ordinateur tient (connection-github.ts) : son login, aucun, ou pourquoi il ne se lit pas. L'étape du compte du parcours d'ajout le dit, et le relit au bout d'une connexion.
  compteGitHub?(): Promise<AccountGitHub>;
  // GitLab (gitlab.com) by the `glab` of this computer, only when the chef picks GitLab (connection-gitlab.ts); its end arrives by `surConnexionGitLab`.
  seConnecterAGitLab?(): Promise<StartOfGitLab>;
  compteGitLab?(): Promise<AccountGitLab>;
  preterGitLabAGit?(): Promise<{ kept: true } | { setUp: true } | { refus: string; detail?: string }>;
  // L'état de `git`, `gh` (et son compte) et `claude` (connecté ou non) d'un coup, chacun avec son geste s'il manque.
  prerequis?(): Promise<Prerequisites>;
  // Lance le login de Claude Code (`claude auth login`, dans le navigateur) : connecté, annulé, ou raté avec sa raison.
  seConnecterAClaude?(): Promise<ResultOfClaudeLogin>;
  // Ouvre une page qu'un échec du runtime a nommée (installer `gh`, demander l'accès), ou celle qui dit comment obtenir un outil qui manque au second ; rend faux pour toute autre.
  ouvrirLaPage?(url: string): Promise<boolean>;
  // The kitchen's agents of a project (agents/source.js), read from GitHub alone; and a ticket that reading gave, opened.
  agentsAtWork?(project: string): Promise<unknown>;
  openAgentLink?(url: string): Promise<boolean>;
  // La réponse du chef à la carte de TODO d'un ticket (card-todo.ts) : un choix par son rang, ou son texte. Rien pour un projet sans box.
  repondreCarte(project: string, ticket: number, answer: import("../card-todo.ts").Answer): Promise<import("../card-todo.ts").Rendered | undefined>;
  // A design request's images and questions, and the chef's answer: one comment, never a merge (design-review/).
  readDesign(project: string, ticket: number): Promise<import("../design-review/read-review.ts").DesignSeen | { refused: string }>;
  answerDesign(project: string, ticket: number, answer: import("../../../runtime/src/shared/design/review-file.ts").DesignAnswer): Promise<import("../design-review/answer-design.ts").DesignSent>;
  // A card to look at: dismissed, or answered with a remark that files a new ticket.
  readLook(project: string, ticket: number): Promise<import("../design-review/read-review.ts").DesignSeen | { refused: string }>;
  dismissLook(project: string, ticket: number): Promise<import("../../../runtime/src/shared/to-look-at.ts").LookSent>;
  remarkOnLook(project: string, ticket: number, remark: string): Promise<import("../../../runtime/src/shared/to-look-at.ts").LookSent>;
  // Un lien de la ligne d'un projet en lecture seule (vue/read-only/) : comment obtenir l'écriture sur son dépôt, ou le forker — ouvert pour le seul dépôt que la dernière lecture dit en lecture seule (read-only.ts).
  ouvrirLectureSeule?(project: string, page: import("../read-only.ts").PageOfTheReadOnly): Promise<boolean>;
  // Le projet dont l'espace est affiché : sa box est lue, elle seule — `status`, pour le panneau. `demande` revient sur chaque lecture qui y répond.
  regarder(project: string, request: number): void;
  // « Tous les projets » est affiché : toutes les box sont lues, chacune pour elle-même.
  tous(request: number): void;
  // La barre est posée : `faits` est lu sur la box de chaque projet, quel que soit l'écran.
  faits(request: number): void;
  // Un ticket du rail, ouvert sur son issue dans le navigateur. Faux : l'adresse que la box a rendue pour lui n'est pas en https, il n'est plus dans les derniers faits lus, ou le poste n'a pas pu l'ouvrir.
  ouvrirIssue(project: string, ticket: number): Promise<boolean>;
  // Un ticket de Livré, ouvert sur sa PR mergée dans le navigateur. Faux : l'adresse que la box a rendue pour elle n'est pas en https, il n'est plus dans les derniers faits lus, ou le poste n'a pas pu l'ouvrir.
  ouvrirPr(project: string, ticket: number): Promise<boolean>;
  lireConversationDeCarte(project: string, ticket: number): Promise<Conversation>;
  envoyerALaCarte(project: string, ticket: number, message: string): Promise<Sent>;
  surConversationDeCarte(receive: (project: string, ticket: number, conversation: Conversation) => void): void;
  ecrire(id: number, data: string): void;
  redimensionner(id: number, columns: number, lines: number): void;
  // La molette dans un shell persistant : l'historique de sa session, de `lines` lignes — > 0 remonte, < 0 redescend.
  scroll(id: number, lines: number): void;
  surSortie(receive: (id: number, data: string) => void): void;
  surEtat(receive: (terminal: Terminal) => void): void;
  // Ce que `faits` a rendu pour un projet : de quoi dessiner, ou ce qui a été obtenu à la place.
  surFaits(receive: (receivedOne: Drawable) => void): void;
  // Le chef a choisi un projet dans le menu de la barre des menus : la fenêtre est déjà au premier plan, le projet s'ouvre.
  surOuvrirProjet(receive: (project: string) => void): void;
  // L'état de la mise à jour de l'app installée, à chaque changement (voir `miseAJour`) : un téléchargement le dit à chaque pour-cent gagné.
  surMiseAJour(receive: (state: StateOfUpdate) => void): void;
  // Les stations appairées, relues sur GitHub toutes les trente secondes, chacune en une ligne. La dernière lecture d'avant le démarrage de la vue est dans `demarrage`.
  surStations(receive: (seenOne: SeenOfStations) => void): void;
  // Les projets des stations, relus à chaque lecture des stations : où en est chacun, sur chacune.
  surProjetsDesStations(receive: (seenOne: SeenOfProjects) => void): void;
  // L'accueil (home.ts), redessiné à chaque lecture qui le change : une ligne par projet, une par station, et la ligne de santé. Le dernier d'avant le démarrage de la vue est dans `demarrage`.
  surAccueil(receive: (seenOne: Home) => void): void;
  // Le fichier des projets a changé — ou l'app vient de désinstaller un projet de sa box. `fermes` : les terminaux des projets qui ont quitté la liste.
  surConfiguration(receive: (configuration: Shown, closed: number[]) => void): void;
  // Une étape de la copie d'un projet qu'une station porte, pendant son ouverture : la phrase du runtime, et son pourcentage.
  surOuverture?(receive: (repository: string, step: Progress) => void): void;
  // La connexion à GitHub finie : connecté, ou pourquoi pas.
  surConnexionGitHub?(receive: (end: EndOfConnection) => void): void;
  surConnexionGitLab?(receive: (end: EndOfGitLab) => void): void;
};

declare global {
  interface Window {
    brigade: Bridge;
  }
}

// `liste` : la dernière lecture de la liste des projets sur GitHub, absente avant la première. Lue, ou ce qui l'a empêchée : ce qui ne se joint pas (`injoignable`, `inattendu`), ou `oublie`, la session GitHub refusée.
export type ListOfPhone = { a: string; lue: true } | { a: string; lue: false; reason: "injoignable" | "inattendu" | "oublie"; said: string };
// Le téléphone, tel que le pont de l'app Android le garde : `github`, sa connexion à GitHub — le compte sous lequel il lit, nul quand GitHub ne l'a pas dit ; absente tant qu'il n'y est pas connecté, et la vue s'ouvre alors sur la connexion.
export type Phone = { github?: { compte: string | null }; liste?: ListOfPhone };

// Le geste d'une pièce qui manque : une page à ouvrir, un geste que l'app lance (l'id que la vue appelle), ou les mots de ce qu'il faut faire.
export type ActionOfPrerequisite = { kind: "install"; page: string; label: string } | { kind: "app"; id: "github-sign-in" | "claude-login"; label: string } | { kind: "words"; words: string };
export type StateOfPrerequisite = {
  id: "git" | "gh" | "glab" | "claude" | "codex";
  name: string;
  state: "ready" | "missing" | "signed-out" | "unknown";
  // Le compte GitHub connecté, pour `gh`.
  login?: string;
  detail?: string;
  action?: ActionOfPrerequisite;
};
export type Prerequisites = { ready: boolean; items: StateOfPrerequisite[] };
export type ResultOfClaudeLogin = { state: "logged-in" } | { state: "cancelled" } | { state: "failed"; reason: string; detail?: string };
// Les types du suivi du ticket de démonstration, lus par la vue et par le main.
export type Step = "queued" | "cooking" | "pr-open" | "ready" | "merged";
// `stopped` : la cuisine ne sert pas le ticket — parqué (`who` : qui il attend), une question pour le chef, ou sa dernière prise ratée ; `why` : le mot de la cuisine sur le ticket.
export type Stopped = { kind: "parked"; why: string; who?: string } | { kind: "question"; why: string } | { kind: "take-failed"; why: string };
export type Followed = { state: "followed"; step: Step; pr?: number; stopped?: Stopped } | { state: "failed"; reason: string };
