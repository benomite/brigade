# Feature map

What Brigade's app does, in the words a user (and a ticket) uses. One section per feature: what it does, how a user reaches it, what proves it works. Name a feature in a ticket by its heading.

`runtime/test/feature-map.test.ts` keeps this page true: every gallery screen (the tool `capture --liste`) belongs to exactly one feature, and every screen, test file and doc named here exists. A new screen without a feature, or a feature whose proof was deleted, turns that test red. To see a screen (tools of `.brigade/tools.json`): `capture <screen> <file.png>`; to click through it: `drive` (see `scripts/capture-ecran/README.md`).

A section has four lines: a sentence, `Reach`, `Screens` (gallery names, comma-separated) and `Tests` (repository paths).

## Home

All the projects on one page: who is at work, what needs a human, the stations of the account.

- Reach: open the app, or click `Home` in the left bar.
- Screens: `tous-les-projets`, `tous-les-projets-telephone`, `tous-les-projets-gitlab`, `tous-les-projets-installee`, `projet-5637-accueil`, `stations-du-compte`, `stations-du-compte-vide`, `stations-une-liste`, `stations-version-inconnue`, `accueil-cuisine-arretee`
- Tests: `app/test/home-vue.test.ts`, `app/test/home.test.ts`, `app/test/hold-the-home.test.ts`

## Left bar

One tile per project, with its acronym and color, in the order the user chose.

- Reach: always visible on the left of the app.
- Screens: `barre-des-projets`, `barre-sigle-ecrit`, `barre-sigle-reglage`, `couleurs`, `couleurs-libre`
- Tests: `app/test/bar.test.ts`, `app/test/colors.test.ts`

## Shared project list

The list of projects follows the user across their computers and phone (a GitHub gist).

- Reach: the left bar, after signing in on a second device; a one-time migration screen on the first run.
- Screens: `liste-partagee-barre`, `liste-partagee-couleur-ordre`, `liste-partagee-migration`, `liste-partagee-pas-a-jour`, `projet-5643-partage-sans-local-avant`, `projet-5643-partage-sans-local-apres`, `telephone-liste-partagee`
- Tests: `app/test/shared-list.test.ts`, `app/test/shared-list-migration.test.ts`, `app/test/shared-list-phone.test.ts`

## First launch

The first screens on a new computer: sign in to GitHub, pick the stations and projects.

- Reach: open a freshly installed app.
- Screens: `premier-lancement`, `premier-lancement-connexion`, `premier-lancement-indisponible`, `avis-de-fond`, `projet-5644-avis-de-fond`, `projet-5644-avis-de-fond-bienvenue`
- Tests: `app/test/first-launch.test.ts`, `app/test/first-launch-login.test.ts`, `scripts/capture-ecran/test/background-notice.test.ts`

## Welcome

The first screen of a fresh install, before anything else: what Brigade is, then git, GitHub and Claude Code with their state and, for a missing one, its button (`Sign in with GitHub`, `Log in to Claude`) or the page to install it from and `I installed it`. All ready, it says so and `Continue` goes on.

- Reach: open the app with no project yet.
- Screens: `bienvenue`, `bienvenue-connexion-code`, `demo-echec`, `demo-echec-simple`, `demo-garee`, `demo-cuisine-arretee`
- Tests: `app/test/vue/welcome/welcome.test.ts`, `app/test/vue/demo/demo.test.ts`, `app/test/demo/stopped-demo.test.ts`

## Add a project

Pick one of the account's repositories with a click; the app prepares it and says who cooks it.

- Reach: `Add a project` in the left bar.
- Screens: `ajout`, `ajout-claude-non-connecte`, `ajout-gitlab`, `ajout-gitlab-non-connecte`, `installation-projet-sans-station`, `which-station-serves-stations-of-the-account`, `depart-du-projet`
- Tests: `app/test/hold-the-addition.test.ts`, `app/test/addition.test.ts`

## Onboarding of a project

The four steps from a new project to its first ticket: who cooks it, repository setup, ready.

- Reach: open a project that is not ready yet.
- Screens: `parcours-premier-projet`, `parcours-en-echec`, `parcours-pret`, `parcours-sans-bac`, `depot-refuse`
- Tests: `app/test/journey-project-end-to-end.test.ts`

## Project board

A project's tickets as six columns, each ticket a card of three sizes; the main branch's state on top. A card with recorded tokens shows its total and a thin bar of them split by role (cook, pass, manager, supervisor, closer).

- Reach: click a project in the left bar.
- Screens: `espace-projet`, `espace-projet-ici`, `espace-projet-gitlab`, `espace-projet-cuisine-neuve`, `espace-projet-cuisine-neuve-chef`, `espace-projet-cuisine-neuve-telephone`, `espace-projet-cuisine-refusee`, `espace-projet-epopees`, `espace-projet-epopees-telephone`, `espace-projet-station-arretee`, `espace-projet-second-replie`, `projet-5275-tableau`, `projet-5275-lecture-ratee`, `projet-5275-main-en-cours`, `projet-5275-main-rouge`, `projet-5319-tableau`, `projet-5319-tableau-cobalt`, `projet-5321-tableau`, `projet-5275-couleur-cobalt`, `projet-5275-couleur-mint`, `projet-5275-couleur-olive`, `projet-5275-couleur-peach`, `projet-5275-couleur-raspberry`, `projet-5580-attente`, `projet-5611-prise-ratee`, `projet-5637-epopee-garee`, `projet-blocages`, `projet-choix`, `projet-refuse`, `rail-lecture-perimee`, `rail-pause-rail-garde`, `rail-pause-sans-rail`
- Tests: `app/test/board/kitchen-board-view.test.ts`, `app/test/board/rail-github.test.ts`, `app/test/rail-paused.test.ts`, `app/test/board/card-take-failed.test.ts`, `app/test/board/tokens-by-role.test.ts`

## Tokens band

The project's tokens of the day and of the week, split by role (cook, pass, manager, supervisor, closer; what no ticket spent stays under its role, so each total is the command's total), with the work they bought: tickets merged, sent back, reworked. It is the output of the runtime's `tokens <project>` command, run by the app on this computer's kitchen; when the command cannot be read the band says so and shows no number.

- Reach: click a project in the left bar; the band is on top of the board.
- Screens: `projet-jetons`, `projet-jetons-illisibles`
- Tests: `app/test/vue/tokens/tokens-band.test.ts`, `app/test/tokens-of-project.test.ts`

## Ticket times

The median and p75 time of a served ticket, and the time since a project was added.

- Reach: the band at the top of a project.
- Screens: `rail-temps`, `projet-delai-court`, `projet-delai-fige`, `projet-temps-depasse`, `projet-temps-normal`, `projet-temps-vide`
- Tests: `app/test/delay.test.ts`

## Ticket sheet

A card opened: its details, its life as a line, its tokens by role (each role with its mark, color and tokens, next to the total), the conversation with the second.

- Reach: click a card's title on the board.
- Screens: `espace-projet-feuille`, `espace-projet-feuille-echec`, `espace-projet-feuille-frise`, `espace-projet-feuille-moteur`, `espace-projet-feuille-endpoint`, `espace-projet-gestes`, `projet-5275-feuille`, `projet-5275-feuille-illisible`, `projet-6579-jetons-par-role`, `projet-6579-jetons-sur-la-carte`
- Tests: `app/test/vue/components/card-opened.test.ts`, `app/test/details-github.test.ts`, `app/test/board/tokens-by-role.test.ts`

## Conversation with the second

Ask the second about a ticket from its sheet: empty, waiting, a thread, an error. The project's second also runs on a station that serves the project (#6669), with the computer's role, queue context, hooks and engine, so it works with the computer off.

- Reach: open a ticket's sheet, then the conversation.
- Screens: `feuille-conversation-attente`, `feuille-conversation-erreur`, `feuille-conversation-fil`, `feuille-conversation-vide`, `feuille-conversation-telephone-attente`, `feuille-conversation-telephone-erreur`, `feuille-conversation-telephone-fil`, `feuille-conversation-telephone-vide`, `feuille-todo-conversation`
- Tests: `app/test/vue/sheet/conversations.test.ts`, `app/test/card-conversations.test.ts`, `runtime/test/commands/second.test.ts`, `runtime/test/paquet/second-de-la-station.test.ts`

## TODO card

A question or a merge for the chef: choose, write, send; what was sent and where it stands. The long-term question card is one of them (#6386): the one TODO card with no ticket, of a project whose kitchen has no work: no second session open, rail and backlog empty (ideas aside), and the product doc's `## Direction` lists no next milestone. It asks where the project goes, for whom, and what comes after the last milestone; `ask the second` writes the question in the second, without Enter. Gone when any of these stops holding; none when the doc cannot be read. The play-the-build card (#6629) is the other one with no ticket: a project that declares `Play`, whose base branch moved since the commit last launched, shows one cream card with one line of the merged ticket titles, `Play the build` (a failure reads in one line, the button becomes `Try again`) and the answer field, whose answer is written in the second without Enter; it leaves until the base branch moves again. A ticket parked for the chef that asks nothing is not a TODO card (#6433): an error line where the TODO sits says the kitchen failed to ask and what it does next, and the supervisor puts the ticket back on the rail or asks the real question.

- Reach: a cream card on Home or in a project's TODO column, then `Answer`.
- Screens: `espace-projet-sans-question`, `todo-card-direction`, `todo-card-merge`, `todo-card-not-sent`, `todo-card-question`, `todo-card-sent`, `todo-card-task`, `todo-play-offerte`, `todo-play-lancee`, `todo-play-echec`, `telephone-reponse-envoyee`, `review-todo`, `review-attente-autres`, `review-preuve-build`, `review-preuve-captures`, `review-preuve-reference`, `review-preuve-sample`
- Tests: `app/test/vue/components/card-todo.test.ts`, `app/test/vue/components/todo-action.test.ts`, `app/test/question.test.ts`, `app/test/board/direction-card.test.ts`, `app/test/board/play-card.test.ts`, `app/test/park-without-question.test.ts`, `runtime/test/kitchen/park-without-question.test.ts`

## To look at

A screen change the pass merged on its proof, or a risk-zone change that reopens no leg of the lethal trifecta, which the chef looks at afterwards: the ticket, the merged PR, the screens before and after (or the kitchen's sentence, for a change with no screen), `Dismiss`, or a remark that files a new ticket. It blocks nothing and is not counted as waiting.

- Reach: the `To look at` list next to a project's TODO, and under the questions on Home.
- Screens: `to-look-at`, `to-look-at-open`, `to-look-at-phone`
- Tests: `app/test/board/look-todo.test.ts`, `app/test/vue/look.test.ts`, `app/test/vue/components/screen-change.test.ts`

## Design review

Approve a change that touches the screens: before and after side by side, `Approve and merge` or `Refuse` (with the chef's reason: `Rework it` or `Drop it`).

- Reach: a card that says `Review`.
- Screens: `design-review`, `design-review-diagram`, `design-review-diagram-phone`, `design-review-diagram-security`, `design-review-eleven`, `design-review-eleven-tall`, `design-review-image-error`, `design-review-new-screen`, `design-review-phone`, `design-review-refuse`, `design-review-refuse-phone`, `design-review-unknown`
- Tests: `app/test/design-review/answer-design.test.ts`, `app/test/design-review/read-review.test.ts`, `app/test/vue/design-review/design-review.test.ts`, `scripts/capture-ecran/test/design-review-keyboard.test.ts`
- Diagram: `docs/design-review-flow.md`

## Design sketches

Choose a direction among two or three sketches before the code is written.

- Reach: a card that says `Choose a direction`.
- Screens: `design-sketches`, `design-sketches-phone`, `design-sketches-tall`
- Tests: `app/test/vue/design-review/design-sketches.test.ts`

## Stations tab

Who cooks a project: this computer, a station, nobody; stop, move, quota, engine.

- Reach: a project, then `Stations`.
- Screens: `stations-tab-ajoute`, `stations-tab-arret`, `stations-tab-cuit`, `stations-tab-deplacement`, `stations-tab-hors-ligne`, `stations-tab-ici-refuse`, `stations-tab-non-servi`, `stations-tab-personne`, `stations-tab-quota`, `choix-station-qui-cuit`, `who-cooks-stations-of-the-account`, `moteur-carte`, `moteur-carte-principal`, `moteur-carte-sans-secours`, `moteur-carte-listes`, `moteur-carte-secours`, `engine-card-endpoint`, `engine-card-endpoint-unset`, `stations-tab-moteur-publie`, `stations-tab-moteur-sans`, `cooks-box-hors-fichier`
- Tests: `app/test/vue/stations`, `app/test/settings-of-the-station-endpoint.test.ts`, `app/test/engine-endpoint-try.test.ts`, `app/test/serve-here.test.ts`, `app/test/git-sign-in.test.ts`, `app/test/quota-github.test.ts`

## Move the kitchen

Move where a project is cooked between a station and this computer.

- Reach: a project's space, `move the kitchen`.
- Screens: `demenager-choix`, `demenager-refuse`, `demenager-sur-ce-mac`, `demenager-sur-ce-pc`
- Tests: `app/test/vue/kitchen/move-of-kitchen.test.ts`, `app/test/vue/kitchen/move-step.test.ts`

## Agents tab

Every agent of the kitchen (manager, cook, pass, supervisor, closer): what it is for, what it does now or since when it is idle, and its last actions, read from GitHub. The closer's block never says idle: it shows its last closing issue (linked, with the date it opened) and, when it cannot run, the reason its station gives (no calibration, a closing issue still open, N of 20 merges left), or that no station serves the project.

- Reach: a project, then `Agents`.
- Screens: `onglet-agents`, `onglet-agents-telephone`, `onglet-agents-vide`, `onglet-agents-attente`, `onglet-agents-closer-telephone`, `onglet-agents-raison`, `onglet-agents-sans-station`
- Tests: `app/test/vue/agents/agents-tab.test.ts`, `app/test/vue/agents/agents-at-work.test.ts`

## Know-how tab

The project's lessons: list, edit in place, remove.

- Reach: a project, then `Know-how`.
- Screens: `savoir-faire-liste`, `savoir-faire-edition`, `savoir-faire-vide`
- Tests: `app/test/hold-the-know-how-of-projects.test.ts`

## Settings tab

A project's settings: what the app keeps (label, colors, menu bar) and what the repository shares, and its removal from the app, which can stop serving it on this computer's station too.

- Reach: a project, then `Settings`.
- Screens: `reglages`, `reglages-cuisine-defauts`, `reglages-cuisine-chef`, `reglages-reviews`, `reglages-retrait-ici`, `reglages-retrait-arrete-ici`, `reglages-retrait-autre-station`
- Tests: `app/test/tabs-of-project.test.ts`, `app/test/accent.test.ts`, `app/test/removal.test.ts`

## Shell beside the project

A persistent shell of this computer shown at the right of a project.

- Reach: the shell button in a project's space (desktop only).
- Screens: `shell-ce-mac`, `shell-ce-pc`
- Tests: `app/test/shells.test.ts`

## App updates

The app's own update: available, downloading, ready, error, outdated; a newer version published.

- Reach: the line at the top of Home.
- Screens: `mise-a-jour-depassee-installer-mac`, `mise-a-jour-depassee-mac`, `mise-a-jour-disponible-mac`, `mise-a-jour-disponible-pc`, `mise-a-jour-erreur-mac`, `mise-a-jour-erreur-pc`, `mise-a-jour-prete-mac`, `mise-a-jour-prete-pc`, `mise-a-jour-telechargement-mac`, `mise-a-jour-telechargement-pc`, `mise-a-jour-verification-mac`, `mise-a-jour-verification-pc`, `nouvelle-version-mac`, `nouvelle-version-windows`, `tous-les-projets-mise-a-jour`
- Tests: `app/test/banner-update`, `app/test/update`

## Phone

The Android app: sign in with a code, Home, answer a card.

- Reach: install and open the Android app.
- Screens: `telephone-lancement`, `telephone-connexion-code`, `telephone-connexion-refus`, `telephone-connecte`
- Tests: `app/test/phone-connected.test.ts`, `app/test/vue/connection-github/phone-forgotten.test.ts`

## Phone's Second tab

A project's Second tab on the phone: the second runs on a station of the project that publishes a terminal (`terminal.json` in its gist), and the phone shows it in xterm. It says which station it is on and lets the chef switch; it says connecting, no station publishes a terminal, no address answers, credential refused, wrong fingerprint, the second ended (with a button to reopen it). Leaving the tab and coming back reopens the connection.

- Reach: on the Android app, open a project, then its `Second` tab (last of the project's tabs).
- Screens: `telephone-second-ouvert`, `telephone-second-connexion`, `telephone-second-injoignable`, `telephone-second-termine`
- Tests: `app/test/vue/phone-second/phone-second.test.ts`, `app/test/stations/stations.test.ts`

## Components

Every component of the interface in all its states, on one page.

- Reach: not a user screen; the gallery's page of components.
- Screens: `components`
- Tests: `app/test/hover.test.ts`, `app/test/action-button.test.ts`, `app/test/skin.test.ts`
