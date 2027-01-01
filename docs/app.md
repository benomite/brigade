# The app

A window on your computer (Mac, Windows, Linux) or a phone (Android): your projects in an icon bar, and in each one the
kitchen's rail read from GitHub and a real terminal where the second runs. You no longer open a terminal, you no longer
move into a folder.

The app **adds nothing to the kitchen**. It reads GitHub with this computer's `gh` token, writes the chef's gestures
there (a comment, a label), and writes commands into the second's terminal. The code of `app/src` stays under 46,300
lines of code, counted after formatting and without comments or blank lines, prose and binary assets excluded:
`app/test/taille-de-app-src.test.ts` counts them and fails above.

## The app is not the kitchen

**What cooks is the kitchen** (`runtime/src/kitchen/`), run by this computer's station or by a server's, with or without
the app. Closing the app stops nothing there, and stopping a kitchen does not close the app.

**The app runs this computer's station**: on a computer it finds the station of the machine running, or starts it
(`app/src/workstation/`, `app/src/station-background/`); the station lives on in the background when the app is closed and
survives an update of the app (`app/src/update-background/`). On a phone the app is a workstation: it drives, it does not
cook (`app/src/workstation/role.ts`). Projects cook on the stations that serve them; the app reaches no other machine.

**A host whose `node` binary or runtime is gone leaves according to who manages it** (`app/src/station-background/launchd.ts`, #4972).
`launchdOf` says whether launchd's `brigade.station` agent holds this process. A managed host exits with code 1 and launchd
restarts it from the plist the app rewrote. An unmanaged one would be restarted by nobody: it stops its station and gives back
the station mark, has launchd (re)load the agent from its current plist, checks that the host launchd started runs and holds
the station, and only then exits. If that host does not start, it keeps running, restarts its own station, and logs why in
`fond.log` (retried after a minute). Without `launchctl` (Linux, Windows) no manager restarts it and none can take the station: it exits with code 0
and says so in `fond.log`, and the open app starts the installed host within a minute (#4975, below).

**An updated app replaces a host that runs older code** (`app/src/station-background/replacement.ts`). The host
outlives app updates, so a fix never reaches a host started before it. When the app opens, it looks at the host that holds the
station directory and calls it stale when its version (`fond.json`, written by hosts since #4883) is older than the app's or
unknown, when its kitchen (`en-service`) is older, or when its binary, its script or its working directory no longer exists
(the copy of the app an update removed; Windows does not say a working directory, so it is not judged there). Before it
touches a process it checks that it is this station's host: its command runs `station-background/host.ts` on this station
directory, and what holds the host says it holds that pid; a process it cannot identify is never stopped. Only the host's
process (and its kitchen) stops: agents under their relays keep running, and the new kitchen collects their results. The
replacement and the login-item registration run under a lock on the station directory (`remplacement.verrou`, holding its
pid): an app opened twice at once replaces once, and the lock of an app that quit in the middle is taken over, so there are
never two hosts or two kitchens. With no host running, because a person stopped the station (`Quit the station`), the
replacement starts nothing. Per platform:

| Platform | What holds the host | How a stale host is replaced |
| --- | --- | --- |
| **macOS** | the launchd agent `brigade.station` (`~/Library/LaunchAgents`) | the plist is rewritten and the agent unloaded and loaded again; launchd must say the agent holds that pid |
| **Linux** (desktop) | nothing: the host has no service manager, the app launches it detached (`background.ts`) and it outlives the app | the station mark `app.pid` must name the process and the process must be the user's; it gets the signal that `Quit the station` sends (`SIGTERM`), which stops its kitchen and not the relays, then the app launches the host of the installed app |
| **Windows** | the `Run` value `brigade-station` starts it at logon, and the app launches it when none runs | the station mark must name the process; `taskkill` stops the host, then its kitchen (the process named in `en-service`, only if the host is its parent), never the relays, then the app launches the host of the installed app |
| **Phone** (Android) | no host: it drives, it does not cook | nothing is looked at, stopped or added |

**The rules of the Mac outage of 30 November 2026 (#4968) on Linux and Windows** (#4975): *Wait for launchd and retry error 5*
(#4971) does not apply, the host has no service manager: the replacement stops the host, waits for it to be gone (Linux:
`SIGTERM` up to 30 s; Windows: `taskkill`) and launches the installed one under the lock, which already means one host.
*An unmanaged host never exits expecting a restart* (#4972) applies in its honest form: nothing can take over, so the host
exits and the open app restarts it. *Adopting an unmanaged host* (#4973) does not apply: an unmanaged host is the normal state
there, and `adoptTheUnmanagedHost` returns at once off a Mac. *Restarting a stopped kitchen* (#4974) applies unchanged
(`attached.ts` launches the host itself when launchd does not hold it): within a minute, three tries, then the line and
`Start it again`; `Quit the station` writes the stop mark on every platform, so a stopped kitchen stays stopped. With the app
closed, a Linux host stays stopped until the app opens, and a Windows host until the next logon (the `Run` value).

On Linux and Windows no systemd unit or scheduled task is added: the host never had one, and adding a login start is a product
choice, not a replacement. In every case the host that comes back is waited for a minute, and its pid, version and kitchen are
checked before the app says it runs the new version.

**When the replacement fails, the old kitchen keeps running** (`replacement.ts`, #4885). If launchd refuses the new agent or the
new host does not take over within the minute, the app stops the failing agent and loads the old definition again: the kitchen
that was running starts again, when the files of its agent (`node`, host, kitchen) still exist, and the agents under their relays
are not stopped. If those files are gone, nothing is started again and the failing agent stays unloaded, so launchd never loops
on it. A kitchen that a person stopped while it was replaced (the agent is no longer loaded) is not started again. The failure
is written to `remplacement.echec` (app version, tries, the version that still runs, the cause) and the project page of this
computer shows one short sentence while that kitchen runs: `This computer's kitchen still runs 1.4.5. The update to 1.5.1
failed.` The technical cause (for example the launchd error) is in a detail that opens under it, so the line never pushes the
rail out of view. The sentence is shown only while it is true (#4989): the app compares the version in service (`en-service`)
with its own, and when the kitchen runs the app's version or a newer one the line is not shown and `remplacement.echec` is
removed; a version that cannot be read is never claimed to be an old one. Only the projects this computer cooks (`ici`) carry
it, never a project cooked by a server. The app does not retry in a loop: it tries once more at the next opening, then stops trying until the
app is updated (a new version starts again at one try); a replacement that succeeds clears the note.

On Linux and Windows the same holds for the host: the app keeps the command line of the old host before it stops it, and when the
replacement fails afterwards it first stops the new host that holds the station (identified as the old one was, stopped the same
way), so a new host whose kitchen fails does not keep the station and retry it in a loop, then launches the old host again, detached, from that command line, if its binary, its script and its
working directory (not judged on Windows, which does not say it) still exist and no other host holds the station. If those files
are gone, nothing is launched and the cause says so (`the files of the old host are gone: it is not started again`).

**After an update, the kitchen runs again by itself** (#4968; the morning of 30 November 2026 is replayed from start to end by one
test with a fake launchd, `app/test/station-background/replacement.test.ts`). What the app does, in the order it happens:

- **It waits, then retries.** After `bootout` the app waits until launchd has really removed the agent before it loads it again.
  A refusal such as `Bootstrap failed: 5: Input/output error` is retried for up to 30 seconds, with no second host (#4971). If it
  still fails, the old kitchen is put back the same way, and the failure is noted as above.
- **It puts an unmanaged host under launchd.** A host that launchd does not hold (the app launched it while launchd refused, or
  it outlived the agent) is stopped alone, without its cooks, and launchd starts the host of the current definition; the agent's
  own instance used to end with code 0 because another host ran, and launchd did not start it again. There are never two hosts or
  two kitchens, and the line of a refused replacement from before disappears (#4973).
- **A host that expects a restart only does so when launchd holds it.** An unmanaged one hands over to launchd before it
  exits (see above, #4972).
- **It restarts within a minute.** With the app open, when no host runs and nobody stopped it, the app starts one within a minute
  — through launchd on a Mac, never by launching the host outside it — and tries three times at most (#4974).
- **It says when it cannot, and offers one action.** After three failures the app stops trying and shows one line,
  `this computer's kitchen is stopped — <why>`, with `Start it again`, which tries once more and clears the line when it works.
- **The home says it too, never "idle".** While this computer's kitchen does not run, every project it cooks reads `kitchen stopped`
  (red) on the home, and the home's head shows `This computer's kitchen is stopped: nothing cooks here` (its cause on hover once
  the app gave up) with `Start it again`; when the demo card is shown, that line and its button are in the card, under its steps
  (`app/src/vue/components/kitchen-stopped/`, #5638).
- **The first launch on a blank Mac starts it.** The station directory is created before the replacement lock
  (`remplacement.verrou`) is taken, so the first opening registers and starts the kitchen with no error (#5638).
- **A kitchen a person stopped stays stopped.** `Quit the station` leaves a mark: the app never starts it again, says nothing, and
  the replacement launches nothing.

The same rules hold on Linux and Windows where the app launches the host itself (the restart within a minute, the line and
`Start it again`, the stopped kitchen); there is no launchd, so waiting for the agent and the handover do not apply there. A
trial with the real launchd on a Mac has not been made: only the fake launchd (`fakeLaunchd` in the test above) has run all of this.

**What #4245 removes.** One station moves the kitchen out of the app: the app will no longer start, replace or restart a host, and
`app/src/station-background/` (host, registration, replacement, the handover to launchd and the restart within a minute) goes with
it, as do its fake launchd tests. The station's own service (`runtime/deploy/installer-station.sh`, `launchd`/`systemd` of
`install.sh`) then does that work once, for the box and the Mac alike. Until then, do not rebuild any of it elsewhere.

## Where your projects are

One file, outside any repository: `~/.config/brigade/app.json` (`BRIGADE_APP_CONFIG` moves it). Per project: a name, a
folder, its repository and branch, its two colors and its tile's label. The app creates it (`{ "projets": [] }`), adds a
project to it, re-reads it as soon as it changes (`app/src/config.ts`, `app/src/tracking.ts`) and every time you come back
to its window. A file it cannot read is never written over: the app shows its path and the reason, and the bar keeps the
earlier projects. A project whose folder is gone stays in the bar, dashed.

## Welcome

With no project yet, the first screen is the welcome (`app/src/vue/welcome/`, #5594; direction `docs/captures/5587/direction.md`),
laid over the app before anything else. It reads the prerequisites (`prerequis`, `app/src/prerequisites.ts`): one row each for
Git and GitHub, then, under `Brigade cooks on one engine of your choice`, one row for every engine this computer offers
(`app/src/engine/here.ts`: the runtime's engines whose safeguards this platform can supply, so a Mac lists the two Claude engines),
each with a dot, its state and, when not ready, its gesture: `Sign in with GitHub`, `Log in to Claude` (`seConnecterAClaude`; the
row turns green when the login holds), the install page with `I installed it`, which checks again, the words to set it up
(Claude (API key): the file `BRIGADE_ANTHROPIC_API_KEY_FILE` names), or, for a model endpoint not set up, its address, model and key
with `Try and save`, which tries it and saves it as the station's engine, as the station settings do. Git, GitHub and any one engine
ready, it says so: `Continue` goes on with the station's engine when it is ready, and `Continue with <engine>` makes another ready
engine the station's engine first (`ecrireReglagesDeLaStation`; a refusal is said under the buttons and the welcome stays). Opening a
project then checks that engine, not Claude Code: only a clear `Not signed in` holds it back. A phone, or an app with a project,
never shows it.

## Connect GitHub, then add a project

- **Connect to GitHub** runs `gh auth login --web --scopes workflow` (`workflow` lets the demo push its CI workflow) (`app/src/connection-github.ts`): the screen shows the one-time code to
  type on the GitHub page that opens. Signed in, the account is read again.
- **Git gets the same sign-in**: this computer's kitchen fetches and pushes with plain git, which a `gh` signed in from the app
  does not set up. Each time a project is served here (`Cook it on this computer`, **Create the demo**, even for a project already
  served), the app asks git, without any prompt, for credentials of github.com; with none, it runs `gh auth setup-git` (`gh`
  becomes git's helper for github.com in `~/.gitconfig`). A git that already has its own credentials is left unchanged
  (`app/src/git-sign-in.ts`). When it fails, the gesture is refused: sign in to GitHub in the app, then try again.
- **Add a project** (the **+** at the foot of the bar, or the button of the Projects block) picks a repository: the list is
  the repositories of this computer's account, most recently pushed first, with a search field
  (`app/src/projects/github.ts`); a public repository is pasted as a link or `owner/name`. One click opens it: the app reuses
  a copy that exists or clones it into `~/Brigade/<name>` (`BRIGADE_PROJECTS_DIR`) — `app/src/local-copy.ts`,
  `app/src/first-launch.ts` — and writes the project into the projects file. A failure says why in one sentence, with
  `Try again`. The station's engine must not be signed out on this computer before a project opens (`app/src/engine/here.ts`).
  **On GitLab** (docs/captures/5759/direction.md): a `GitHub | GitLab` switch sits at the top of the screen, GitHub the default, so the
  GitHub flow is the one above, unchanged. With GitLab picked, the screen asks for the GitLab sign-in (`glab auth login`, in the
  browser, `app/src/vue/add-project/gitlab.js`) only if this computer holds none — GitHub's sign-in is never asked of a project
  that has nothing on GitHub — then lists the gitlab.com projects of the account (`glab api`, `app/src/account/projects/repositories-gitlab.ts`,
  bridge `depotsGitLab`; a link or `group/subgroup/project` pasted is read by `lireUnProjetGitLab`). One click clones it from
  gitlab.com with the computer's git, which holds the GitLab sign-in (`account/git-sign-in.ts`), and the tickets follow the code.
  **Mixing** (tickets on one service, code on the other) is one deliberate extra choice, the quiet button « tickets on the other
  service… » under the list: the code project is picked first, then the tickets' project on the other service, with that service's
  own sign-in if needed. The project is written with its declaration (`tickets` / `code` = `"gitlab"` when they are there, and
  `ticketsDepot`, the tickets' project of a mixed one; a GitHub project carries none), the request each station reads carries it
  (`services`, `ticketsDepot` in `brigade-projets.json`), and `Set up for Brigade` runs `init.sh` with `--ticket-store`,
  `--code-host` and `--tickets-repository`, which the gestures command (`app/src/gestures/`) serves on GitLab (labels, setup merge
  request) and which `.brigade/kitchen.json` declares. A project with a GitLab service shows its chips on its row of the Projects
  block: one (`GitLab · tickets and code`) when one service holds both, two (`Tickets`, `Code`) when they are mixed, the words on hover.
- **A project not set up for Brigade** says so on its page with one button, `Set up for Brigade`: a Claude Code session in
  the second, with the instructions of `app/src/setup/` and its script, writes the labels and a pull request you merge.
- **The demo repository** (`app/src/demo/`, screen `app/src/vue/demo/`): creates the private `<login>/brigade-demo` on the chef's
  GitHub account, already set up (no setup pull request), with the rail labels and one demo ticket (`fire`, sonnet, low effort) whose
  change touches a risk zone of its `.brigade/kitchen.json`, so its pull request waits for the chef's merge. A second call reuses
  the repository and reopens or replaces the ticket. A failure says its cause and what to do; the project is then opened like any other.
  With no project, Home offers **Create the demo** (bridge call `creerLaDemo`): one click creates the repository, opens it and starts the
  kitchen on this computer, with no station question. The demo ticket is then followed (`suivreLaDemo`, every 5 s): queued, taken by a cook on
  this Mac, pull request open, ready to merge. **Merge** (`fusionnerLaDemo`) merges its pull request; once served, **Add your own project**
  opens the add-project screen. A demo ticket the kitchen does not serve says so on the card, in the kitchen's words read from its last
  trusted comment, then what follows (`stopped` of `suivreLaDemo`, one `gh issue view --json labels,comments`): a failed take
  (`The take failed (try 1/3): …`, then `the kitchen tries again by itself`), a ticket parked (`The kitchen stopped on the demo ticket and
  parked it: <why>`, then who it waits for — the supervisor reads parked tickets every 15 minutes —, that it stays in Parked, and
  `or add your own project`), or a question for the chef (what to do: answer it on its card). The card goes on following it.
- **Remove from the app…** (Settings) asks `Yes, remove "<name>" from the app` and takes the project out of the projects file
  (`app/src/removal.ts`). When this computer's station serves it, it asks instead `Yes, remove "<name>" and stop serving it
  here` (its line leaves `<station dir>/kitchen/projects`, `app/src/serve-here.ts`; its clone, state and log stay) or `Yes,
  remove "<name>" from the app only`. The notice names every other station that still serves it, with the line to delete
  there (`docs/installer.md`, "Stop serving a project").
- **A repository you cannot write to** opens read-only: the rail is read, no gesture is offered, and one line gives
  `how to get write access` and `fork it` (`app/src/read-only.ts`).

Code: `app/src/vue/add-project/`, `app/src/vue/project/`, `app/src/vue/read-only/`.

## All projects

The app opens on **All projects** (the round **T** tile), in the approved look (`app/src/home.ts`, `app/src/vue/home/`):

- **Head** (`home/home.js`): `N cooks at work on M projects`, then `N tickets need a human` — or, when none does but a ticket is
  parked for someone other than the chef, `N tickets parked: the kitchen stopped on them`, never `No ticket needs a human`;
  with nothing waiting anywhere, that one line is `No ticket needs a human`. A project that could not be read (its last
  reading failed, or GitHub reads are paused) is not counted, and a yellow line says so.
- **What awaits you** (`home/hold-the-home.js`, #6432): under the head, every TODO card of every project read, one block per
  project — its name and color, then its TODO as it sits at the top of the project (`kitchen/kitchen.js`), every card
  unfolded: its ticket, its question, who and until when, and its buttons (the recommended one is not filled with the
  accent here). A click on a choice answers from Home; the ticket's number opens the project and the card's sheet, a design
  review opens its full-screen view. A project that is read only shows its cards without a button.
- **Rows** (`home/projects/`): every project, in the left bar's order. An active row is 52px, a quiet one 38px. A row has the
  name (normal text with a square of the project color), one sentence, a cream count that says what it counts
  (`1 awaiting you`), and the tickets served in 24 hours, only when the project was read. A row never contradicts the head:
  while the app has not told a project's sentence, or told it quiet against the reading the head counts, the row says that
  reading (`1 decision awaits you · 1 cooking`), so a project with a cook at work is never `idle`. A project with a ticket parked for someone other than the chef says
  `the kitchen stopped on N tickets` with the yellow pill `parked` (`parkedOthers` in `app/src/home.ts`), never `nothing waits for you` nor
  `idle`. A project that is held, stuck, paused, parked or not read is never quiet: a
  project not read says `Not read since 14:02: its state may have changed` in yellow (the time of its last reading), or
  `This project could not be read.` when there is none. One click opens the project.
- **Reads**: Home reads nothing itself. It draws what the app already reads for each project (the board, at most once a
  minute per project, nothing during a quota pause) each time a reading arrives. Every row is read from the project's board on
  GitHub (a `taken` card says `N cooking`): the home never says `no station` while the stations are not read (it says
  `stations not read yet`), and the tab bar's small word next to Stations is `cooking` when a card is taken, `stopped` when this
  computer's station is not running, and nothing otherwise — never `offline`.
- On a phone, and in a window under 720 px, the app opens on the same Home as the desktop (#5323): the cooks' state, the tickets
  that need a human, every project's TODO with its buttons, then the projects in the left bar's order, in one column. A
  card's number opens it full screen (`app/src/vue/home/question.js`) with the TODO card, which says `Sending "<answer>"…`, then the sent record, or
  `Nothing was sent. Your answer is still here.` with `Try again`; `Back to Home` returns. The phone has no add button on its
  Home; with no project it offers the GitHub connection. The update line keeps its place above.

## The icon bar

A column of tiles: **T**, one tile per project, **+**.

- A project's tile carries a label of three characters at most, derived from the names and unique (`app/src/acronym.ts`); you
  can write your own in Settings. Its full name is on hover and at the top of the space.
- Tiles are rearranged by dragging; the order is written to `app.json`.
- Each tile carries the project's tab color, and the space its accent (see "A project's colors").

## A project's page

Its menu is **Rail · Stations · Agents · Know-how · Settings** (`app/src/vue/project/menu/menu.js`); Rail opens first and
the app reopens each project on the last tab you used. On a window under 720 px, and on the phone, a **Second** entry joins
them and the page is stacked. There the project page keeps its order (the question, the state line, the open epics), then
the six columns as a 3x2 grid of tiles, each with its name and count, never scrolling sideways
(`app/src/vue/project/narrow/`, #5324): a tap on a tile shows that column's cards below at full width, large first, then
medium, then small. The first column shown is the first one holding a large card; the choice is kept per project until the app
reloads. The tile is chosen by a line under it in the project accent and a check mark, never by color alone. It adds no
reading: the counts and cards are what the board already read.

Above the state line, a project that declares `Play` shows the **play-the-build card** while its base branch has moved since the
commit last launched: one cream card, one line of the titles merged since, `Play the build` and the answer field under it
(#6629, [TODO cards](todo-cards.md)).

### Rail

The rail is read from the project's GitHub repository alone, with this computer's `gh` token, at most once a minute, with
conditional reads (`app/src/board/read.ts`, `app/src/board/kitchen-board.ts`). It draws the kitchen's labels in columns:
**Backlog**, **Ready**, **Cooking**, **Pass**, **Parked**, **Served** (merged in the last 24 hours). Every parked ticket is a card of
Parked and counted there, wherever it is parked: a lone ticket, an epic's child, an epic itself, for the chef or not. Each column is in the
kitchen's order, priority then age, large cards first (see below). **The columns have no color**: six columns of equal width
(206px at least, #5319: a three-line title reads in it; at 1440px they fit with the second folded, and the row scrolls sideways when it is open).
**Every view of a project draws these six, in this order, under these names** (#6434; `columnsOf` in `app/src/vue/kitchen-board/kitchen-board.js`):
a column the board lacks is drawn empty, a title it gives is not read. **The row shows whole columns only**: as many as fit at 206px share its
width, the next one starting right at its edge, and its scroll stops at a column's start; on opening a project it starts at Backlog, and a reading
that follows keeps the chef's scroll. Too narrow for the six, a line above the row names what it hides on each side (`2 more columns: Parked, Served ›`,
`‹ 1 more column: Backlog`), and a click on one brings them in view (`app/src/vue/kitchen-board/hidden-columns.js`).
**A card is one component in three sizes** (`app/src/vue/components/card/`; the view only places what the main process gave):
**large** is cream (`--human`, ink `--human-ink`) with its full title (15px, semibold), its summary, its tags and its action, a button
that leads to the question at the top of the project and never repeats the answer buttons; **medium** is the card surface with a
three-line title (13px, semibold, whole on hover), its summary (the first line of prose of the ticket, three lines at most; a served card says when it merged) and its tags; **small** has no background, a thin line, the same title, summary and tags. The tags are every fact the card has (#5319, `card-facts.ts`, `tagsOf`): time in its column (not in Served), `PR #n`, `+a −r`, `try 2 of 3`, `last try · 3 of 3`, `340k tokens` (the ticket's `spent:` label, #4046; absent until a run has spent some, and on a Served card, which is read from its PR and not its labels; **when the kitchen runs on this computer** the total is the sum of the roles below, #6594), `cooked on <model>` (a ticket cooked on an engine that names its model, the model endpoint: the kitchen's `engine:<id>:<model>` label, #6734), `urgent`, `longer than usual`, `not taken: author not trusted` (a Ready card the kitchen skips for its author, yellow, #5577), and `waits for #N` on a held card. The epic's name is small, on large and medium cards. **Tokens by role** (#6594, direction A of #6593): when the kitchen of the project runs on this computer, the main process runs the runtime's `kitchen/main.ts tokens <project> --by-ticket` once per board read, never for a Backlog card (`app/src/board/tokens-by-role.ts`; the app adds nothing to the runtime) and the card draws, under its tags, a thin bar split by role (cook, pass, manager, supervisor, closer), each part in its role's color and as wide as its tokens, with no per-role numbers. Every run of the ticket counts, retries included, for any engine. A ticket with no recorded tokens, or a command that fails, has no bar and keeps the `spent:` label's total: never a zero split. **A Cooking card shows its cook's plan** (#4052) under its summary: one line per step, cut to the card's width (whole on hover, with its state in words), a check for done, a turning ring for in progress (still for `prefers-reduced-motion`), a clock for next, all neutral. It is read from the kitchen's comment that keeps it (`The kitchen: its cook's plan`, `runtime/src/kitchen/cook-plan.ts`), the last one by a trusted author among the ticket's comments since the take (`?since=`); the kitchen edits that one comment, so the conditional read costs a 304 until the plan moves. A cook that wrote no plan shows none. A yellow
fact (`Last try, 3 of 3`, `longer than usual`) is the state yellow with a triangle and its words. Served has one subheading,
`Not released yet · N`, over the children merged on an epic's branch. The card's number opens its issue; a click, or Enter, on
its title opens its sheet (`openCard` of `app/src/vue/vue.js`). No card shows a CI state. **A rail that was read is always shown**, whatever the state of any station: when the kitchen that cooks
the project is stopped, one line above it says `this computer's station is not running`; it never replaces the rail. With no rail
read, the page says the same sentence as the Stations tab: `No station cooks this project` only when the stations were read and
name none, `Set to cook on <server>. Its state has not been read.` when the project is set to cook on a server whose state is
unknown (or what the server says when it is), and a plain `has not been read yet` when the stations themselves are not read.
**When this computer's station refuses the project** (#5267; `refuses` and `causes` of its `en-service` file, read by `app/src/station-refusal.ts`), the rail starts with one folded line, the `folded` component: `This computer's kitchen does not cook this project.`, and its reason once opened. It sits above the columns, or above the sentence when no rail was read, and goes away as soon as the station serves the project.

- **A card's size and its one key fact** (#5277, `app/src/board/card-facts.ts`, decided in the main process; the view only places the card). Size: **large** when a human must act (`parked:chef` without `approved`, `parked:chef` with `approved`, or `human`), with its action: `Answer`, `Choose a direction` or `Review` (a design request), `Review and merge` (approved), `See what to do` (`human`); **medium** when it is moving or can be taken (Ready with nothing holding it, Cooking, Pass); **small** for a record (Served, parked, held by another ticket, not ready). A card assigned to someone else stays under `Awaiting others`: it is small, with no action, and not the chef's. A `parked:chef` card that asks nothing (#6433, [TODO cards](todo-cards.md)) is the kitchen's failure: medium, with no action, its first tag `No question asked` in yellow. Inside a column: large, then medium, then small; within a size, the kitchen's order stays. Every ticket keeps a card and is counted. The one key fact (`fact`, still read by the sheet and Home), the first that applies: the human action (`Waits for you`; for a merge card, its PR and changed lines, which it always has); `Take failed: <why>` (yellow); `Last try, 3 of 3` (yellow); `<time>, longer than usual` (yellow); `Urgent` (`prio:0` only); `Try 2 of 3`; the PR and its changed lines; the time. The first try shows nothing. A card never carries a CI state. **A card waiting for someone other than the chef** (#5580: Parked, `parked` or the old `waiting`, with no human action) reads as waiting first, never as urgent: under its title, `Waiting for <who>` (or `Waiting, not for you`), what for, and `Follow-up <date>` (or `No follow-up date`), read from the kitchen's last trusted comment that parked it (`Parked for the supervisor: …`, `The kitchen's supervisor: Parked: …`; the date after `until`, `follow up on`… in its reason; `app/src/board/card-waiting.ts`, one comments read per parked card, a 304 while nothing moves). That is its one key fact; its priority stays as a small tag, `prio <n> when back`, in place of `urgent`. **A Ready card whose take failed** (#5611) says so under its title, in the same block in yellow: `▲ Take failed`, then why, read from the kitchen's last trusted comment in the timeline the card already reads (`The take failed (try <n>/3): …`, `runtime/src/shared/take-failed.ts`); any later word of the kitchen ends it. A failed take never puts `taken`, so its card is never in Cooking. **`longer than usual`** is only on Cooking and Pass cards: take the median `durationMs` of the tickets served in the last 24 hours; with fewer than 5 durations there is no alert, otherwise it shows when the time in the column is above both twice the median and the median plus 15 minutes. It uses only what the board already read: no new GitHub call.

- **Open epics in three groups** (#5280, drawn by #5283; `groupEpics` in `app/src/board/epic-groups.ts`, from the `epics` the board already reads). Every open epic, with its `done/total` count and what holds the rest, goes in one group, in this order: **Moving**, when one of its children is cooking, at the pass, or ready with no `waitsFor`, or when its own final PR `epic/<n>` → `main` is open and waits for no chef; it carries the number of cooks at work on it (said only when one works), and `humanToo` (the cream mark) when it also waits for a human. **Waiting for a human**: what to do, as `Try it on Windows with WSL · #4747` (the first child that needs a human, `human` or `parked:chef`, else `Answer the question · #N` or `Review and merge · #PR` when the epic waits for the chef); work still moving keeps it in the first group. **Held, with nothing for the chef to do**: with its reason (`parked` for an epic that carries the label; for a split epic, one line of what holds it, never each child the rail already shows: the open tickets its children wait for, then how many are parked and not ready, as `waits for #5, #8 · 1 parked · 2 not ready` (#6435); or `will be split into tickets`, after the manager's mark on the same line, for an epic with no child that carries `fire`; `waits for epic #57` for an epic with no child while a split epic of its group, `prio:0` or not, is cooked, with or without `fire`: the kitchen set it aside and splits it once that epic is closed, parked, has only its final PR left (#6327), or has only tickets left that wait for a human, `parked:chef` or `human` (#6497)). **Not on the rail**: an epic with no child, not parked and without `fire` (#5634); no agent splits it until `fire` is put on it. No group is named after a kanban column: there, Parked counts only the tickets that carry the label.
- **The state line's facts** (`stateLine`, same file): the cooks at work (cards of Cooking), the last merge (ticket and `mergedAt` of the latest Served card) and the time of the reading. A failed reading keeps the last state with its time and says `stale`; with no earlier reading it says the project could not be read (`unread`, wording of `app/src/vue/rail/read-stale.js`). `main` is what the reading of main's head says (#5278): `green`, `checking` or `red`; left out when nothing was read or the project has no check. `images` is the share of the day's reviews that reached the chef with their images (#6276): read for the open project only, at most every ten minutes and never during the quota pause, from the trusted comments of the last 24 hours (`app/src/review-images-github.ts`), counted by the kitchen's own rule (`imagesOf`, `runtime/src/shared/design/decisions.ts`): a request that shows images, or one that shows none for screens it changes; left out when no such review was asked, or on GitLab.
- **The top of the project** (#5283, `app/src/vue/project/top/`; the order of direction C, `docs/captures/5275/direction.png`). Under the project name and its tabs, in this order, then the board:
  1. **The state line** (15px), for example `3 cooks at work. Main is green. Last merge #41, 10 min ago. Read 2 min ago.` `Main is green.`, `Main is being checked.` or `Main is red.` shows only when a reading of main's head says it; with nothing read, the line says nothing about main. `1 of 3 reviews in 24 h came with images.` follows when a review of the day changed screens. A failed reading keeps the last state, dimmed, with `Last read at <time>.` instead of the age; with no earlier reading the line says `This project could not be read.`
  2. **The first question waiting for the chef**, outlined with `#d8d2c6` (`--line-human`): the question, the recommendation, one button per choice and `Answer in my words`. When more wait, one line under it, `2 more wait for you`, unfolds them; an answered or put-off question leaves room for the next. Keys: `1` to `5` and Enter answer, Esc puts the question off, and the focus moves to the next card after an answer.
  3. **The open epics**, all visible, in three groups side by side, each counted, a group only when it holds an epic, so with none there is no band (#6435): `Moving (n)` (a 4px neutral bar of `done/total`, and `n cooks at work` when one works), `Waiting for a human (n)` (the cream line saying what to do) and `Held (n)` (a small line with what holds the rest, or the manager's mark then `will be split into tickets` for an epic with no child on the rail; Backlog cards carry the manager's mark in place of the word), then `Not on the rail (n)` when an epic is (the gesture: `Add the fire label on GitHub to put it on the rail; the manager then splits it into tickets.`). The word Parked is only the kanban's column of the `parked` labels: the band never counts under it, so a name shared by both counts the same tickets. The title of an epic opens its issue. Long reasons wrap, they are not cut.
  Each child's card carries `epic · <short title>`, and a child in Served merged on the epic's branch says `not released yet`; its epic's name is in the card's muted ink (contrast over 4.5:1). A lone ticket looks as it did, and with no open epic the board is exactly what it was. The groups and the state line are decided in the main process (`haut` of the board, `app/src/facts.ts`): the view only draws them.
- **A card the kitchen holds back** (#4837): a card in Ready, Backlog or Pass (a delivery waiting for the repair of its proof tool, #6127) that waits for open tickets carries `waits for #A, #B`
  (links to their issues; the same on the phone). The list comes from one function shared with the kitchen
  (`waitsFor`, `runtime/src/shared/dependencies.ts`): the declarations of the body (`Depends on #N`, see `dependsOn`) and GitHub's
  "blocked by" links, only those still open. The card stays in its column and is counted there; a closed dependency is not
  shown and the line goes with the last one. No read is added per card: the links come from one read only for an issue whose
  `issue_dependencies_summary.blocked_by` is above zero, kept while the issue is not updated.
- **What waits for the chef** is the tickets parked for the chef (`parked:chef`, even when the supervisor's `parked` is still
  beside it), the manager's questions and the tasks (`human`); the second's queue lists the same cards (#5579). They are red
  cards with their question, one button per choice (the first is recommended), a free-text field with `send`, and `ask the
  second`, which writes a prepared message into the second without pressing Enter (`app/src/card-todo.ts`,
  `app/src/handover-second.ts`). A card parked for the chef has one field, `Answer`, which posts a comment and removes
  `parked:chef`, and `Open on GitHub`. The answer is a comment from the chef's `gh` account
  (`app/src/board-actions/answer-github.ts`). A pull request that waits for its judge (a risk zone, the screens, an epic's release) is the one request of the kitchen (#5982), and it has the one card of the next paragraph, never a `Merge PR #N` choice (#5983). The app never calls GitHub's merge, on the desktop or the phone: the kitchen merges, if the pull request is still the change the judge was shown (#4878). The request's marker line (`<!-- brigade:review-request … -->`, or the old `brigade:merge-request`) is not shown on the card. Cards assigned to someone else are under `Awaiting others`
  **The review card** (#5983): the one request to a human judge (`brigade:review-request`, and the old `brigade:merge-request` and `brigade:design-review`, still read) is one card, whatever its proof. It is in the chef's TODO when its `judge` is the chef, and under `Awaiting others` when it is another human of the project (the card then waits for that login, whoever the issue is assigned to; they see it in their own TODO). It shows the proof next to its reference: the captures before and after, an image next to the reference image of the review rule that applies (the one that asks for captures, else any rule of the request's judge: `reference` in `.brigade/kitchen.json`, a PNG path read on the default branch, never one the delivery supplies), an audio sample with a player (`sample`, at most 2 MB: mp3, ogg, wav or m4a), a link to a build to try (`build`, https only, a plain link); a review whose proof is the change alone (`images=none`) shows its text and no image. It is answered from the computer and the phone alike: `Approve and merge`, or `Refuse` (#6653), which asks for one reason in the chef's own words and offers two outcomes, `Rework it` (a send-back: a cook gets the words) and `Drop it` (`decision=drop`: the kitchen closes the ticket and its pull request unmerged, each with the words). A request that shows images is answered with the design answer marker; one that shows none, with the plain form the kitchen reads (`<!-- brigade:reponse gesture=merge -->`, or the words alone), except a drop, always the marker (`images=none`). The request's marker is not shown. A design request (`<!-- brigade:review-request … images=<hash> -->` for a delivery's screens, `<!-- brigade:design-sketches … -->` for
  sketches, only in a project whose `.brigade/kitchen.json` has a review with a proof judged by the chef (`reviews`; the old `"design": "chef"` reads as one)) has a card with no choice and no answer
  field: its one button, `Review`, opens the design view (`app/src/vue/design-review/`, #4911): full screen over the app, which is inert behind it; Esc and `Close` send nothing and give the keyboard back to the card. **The card opens on the diagram** (#6549, `drawDiagram` in `app/src/vue/design-review/design-review.js`): the review's before/after diagram, one side at a time (`Before`, `After`, and `Both` on the desktop; it opens on `After`), parts as boxes named for the chef, never by file, in a row joined by arrows (stacked, with down arrows, on a phone), a changed part with a thick outline and `changed`, an added one `+ new`, a removed one dashed, struck through and `removed`, a legend and one line naming the changed parts; then the one question, the pass's recommended answer first and filled with its one line of why (`Recommended: <answer> — <why>`), then its other answers: each answer sends the delivery back with that answer, then the chef's comment, as its words, and `Approve and merge` (on once every image is loaded) approves it. The full review text (what was asked, the reasons, the files of each box, the images) is one click away, `Full review`, and is not shown first. A review with no readable diagram shows its text and says why (`No diagram: …`, with the pass's refusal when there is one). Drawn from the request's diagram alone: no network, no case for a project. Each screen is a screen change (`app/src/vue/components/screen-change/`, the same the card to look at shows): side by side first, one image at a time on a phone; `Approve and merge` is on once every image is loaded; `Refuse` opens the reason under the review (full screen on a phone), and `Rework it` and `Drop it` need it; names, notes and reasons are shown as text only. A sketches request (`Choose a direction`, #4912) opens the same view: the question, `These are sketches. Nothing is coded until you choose.`, then 2 or 3 sketches side by side (one at a time on a phone, with previous and next) with their letter, name, reason and `Recommended`; nothing is selected at first; `Choose a sketch` is off until a sketch whose image loaded is picked, then says `Choose B` and sends `choose` with the letter and the optional comment once; `Ask for other sketches` needs a comment and sends `others`; the results are `You chose B` and `New sketches requested`. The app reads the request's folder `docs/captures/<ticket>/` (and `sketches/`) through
  the GitHub API, in the project's own repository at the request's `head`, never from a URL found in text: each file must be a
  plain PNG of 1 MB or less (an audio sample, 2 MB) (a link, a renamed text file or a name outside the folder is refused), and the app computes the
  `images` hash again from the blob IDs and refuses to show a request whose hash differs (`app/src/design-review/read-review.ts`,
  `readDesign`). Blobs are kept by ID; an image that cannot be read says so and is retried alone. The answer is one comment, exactly
  the marker of `answerBody` and the chef's words, then `parked:chef` removed (`app/src/design-review/answer-design.ts`,
  `answerDesign`). It first reads the comments again: if the request changed, nothing is posted (`changed`). It never merges. The
  app reads the request and its answer with the kitchen's own rule (`standingReview` in `runtime/src/shared/design/decisions.ts`, #5129):
  only a comment that starts with the kitchen's words and carries the marker is a request, a newer request to the chef (another
  design request, a parking, a risk zone's merge request) replaces it, and the latest valid answer to it stands. After posting, it
  reads the comments once more and says `sent` only if its answer is that latest valid answer; a newer request or a later answer
  gives `changed`, and the label stays. After a timeout, `postOnce` (`app/src/board-actions/post-once.ts`) reads the comments after
  the standing answer (or the request): the same body is the comment posted, and nothing posted twice; a body not found is
  `unknown`, because GitHub may show a comment late, and `notSent` is only a clear refusal (a 4xx). A retry reads first; if its
  answer already stands and only the label failed, it removes the label alone. `runtime/test/design/same-reading.test.ts` runs the
  app and the kitchen on the same comment threads and checks they agree.
  A child of an epic keeps its sketches in the epic's folder (`docs/captures/<epic>/sketches/`, found by the `Epic: #N` line of its body, then its own folder), as the kitchen writes them. `runtime/test/design/circuit.test.ts` runs the kitchen and these two functions on one fake GitHub, for each delivery of the design review.
  (`app/src/vue/connection-github/`). The chef's TODO is the first question of the top of the project, the others unfolding from one line; its entries answer to
  the keys `1`–`5` and Enter.
- **How long a card waits for the chef** (#4951) is counted from the kitchen's request now waiting: the last comment of a
  trusted author (owner, member, collaborator) that is a question (`Parked for the chef`), a merge (`The pass approves PR #`),
  a design review or a choice between sketches (their markers) — the same comment the card shows (`askedAt`,
  `app/src/board/parked-chef-github.ts`). A new request after a change starts the time again. With no such request (the label
  put by hand), it is counted from when `parked:chef` was put, as the board's timeline read already knows it (`etiquetee`,
  `app/src/board/read.ts`); else no time is shown. The issue's creation date is never a wait. The `awaiting` block, the Todo,
  Home and the phone all read that one time (`app/src/board/wait-of-chef.ts`, `depuis`); a notification shows no time. The
  cards are in the same order, the oldest first, and a card with no known time comes last.
- **A ticket's sheet** (`app/src/vue/sheet/`, opened by `openCard(project, card, element)`) opens on a click on a card's
  title, as a 480px panel on the right, over the second, with the project's line on top; the board does not move. In
  order: number and column; full title; the human action or the key fact; useful details (time, tries, epic, priority,
  PR and lines, what it waits for and why: `#9, still open: this ticket depends on it`); the latest refusal while it applies; what the ticket asks; what was done, once there
  is a delivery; history (dated facts only), drawn as the ticket's life on one line (#4045, `sheet/timeline.js`): a dot per step
  (filed, ready to cook, each cook's try, each delivery, the pass's verdicts — sent back, a yellow triangle, or approved —,
  parked, answered, merged, released), each stretch as long as its step lasted, the whole time and tokens above it. Passing
  the pointer over a stretch, a click, or the arrow keys (Home, End) scrub it; the line under it says the step shown: when,
  what, how long it lasted, what its runs spent, and a legend names the marks: `a step`, `sent back by the pass` (when one is), `as long as its step lasted` (#6435). It opens on the last step and keeps the one shown while the app runs; a ticket with a token split shows a `Tokens by role` section (#6594): each role that spent, with its mark, its color and its tokens, then the total, which is their sum; `Open on GitHub` and `Ask the second`. **On the phone and in a window narrower than 720px the sheet takes the full screen** (same threshold as the page), its first button reads `Back to the project` (at least 44px) and closes it, the board and its column as they were, with focus back on the card; `Ask the second` is not offered there. The details come from the main
  process, read when the sheet opens (`details-github.ts`); GitHub's text is shown as text, with no HTML and no remote
  image. If they cannot be read, the sheet keeps what the board knows, says `The rest could not be read` and offers
  `Try again`, which reads again. Esc or the close button closes it and gives the keyboard back to the card.
- **A failed reading keeps the last rail**, dimmed, and says why on one line; with no network the line reads `offline since
  <time>`. GitHub's rate limit pauses the app's reads: one line says `GitHub quota: N of M left — reading resumes at <time>`
  (`app/src/budget-github.ts`, `app/src/vue/agents/github-pause.js`).
- **Main is green** is read, for the open project only, with the board reading: the base branch's head commit, its checks and
  statuses, at most once a minute, by conditional reads (ETag), never during the quota pause. It is `green` (all finished and
  good), `checking` (one not finished), `red` (one failed) or nothing (no check, or a failed reading), with the time of the
  reading, in the read's `mainVerte` (`app/src/main-green-github.ts`). No view shows it yet.
- **The keyboard is never taken**: while it is in a card, no reading redraws the rail under your hands.
- The app does not park or unpark a ticket, nor change its priority: the second does (`app/src/second/parking.ts`).

The project's **tokens band**, on top of the rail (#6595, `app/src/tokens-of-project.ts`, `app/src/vue/tokens/`): the tokens of the day and of the week split by role (cook, pass, manager, supervisor, closer), each total the one the runtime's `tokens <project>` command prints, and under them the work bought (tickets merged, sent back, reworked). The app adds nothing to the runtime: it runs that command with this computer's `node` and `BRIGADE_STATION_DIR`, and rereads it at most once a minute. A project this computer does not cook, a command that fails or prints what the app does not know gives one line saying the tokens are not readable, and no number.

### Stations

One line at the top says who cooks the project and whether it works (`Cooked by <station> · online`, a move in progress,
`<station> is offline`, `Set to cook on <server>. Its state has not been read.`, `No station cooks this project`), then one card per station that serves it with its state, its
engine, and what it holds (`app/src/vue/stations/`). Gestures: `Cook it on this computer`, `Choose who cooks it`, `Add
a station`, `Stop cooking here` (this computer's list, `app/src/serve-here.ts`), and `Details` (the clone and worktrees
folders, the Claude connection). **The engine on a card**: this computer's card reads its settings; another station's card shows the
engine it publishes in its gist (`moteur` of `brigade-station.json`: id, fallback, until when, copied from `engine` of its `en-service`),
read-only: its engine is chosen on that machine (`station-reglages.json`). An engine this computer cannot supply the three safeguards for
(Codex on macOS, or with a missing or old CLI: `codexSafeguards`) is not offered in the engine and fallback lists, is refused if a change
names it, and, when the file already names it, the card says `nothing cooks here` with the missing safeguard instead of `engine: Codex`.
**The model endpoint** (#6734): with `Model endpoint` as the engine or the fallback, a row under them asks its address (an OpenAI-compatible
API, remote or on this computer), its model and, if it needs one, its key; picked before it has them, it writes nothing until they are given.
`Try and save` first sends one small request to the endpoint's Responses API, the one the agents use (`app/src/engine/endpoint.ts`), and
says in one line that the model answers or why not (no answer, a key asked for or refused, the endpoint's own error): only an endpoint that
answered is saved. The key goes into its own file beside the settings file (`endpoint-key`, readable by its owner only), the settings file
naming only that file (`endpoint.keyFile`); the row then says `key saved` and never shows it again. Saved again with an empty key, the
endpoint keeps its key for the same host only: a new host gets none, and the old key file is removed (`app/src/settings-of-the-station.ts`).
The kitchen reads the settings at each launch, so the next ticket is cooked on that model.
`Move to another station` is offered but refused: the runtime no longer carries a move (#4712).
**`Who cooks <project>?`** offers `this computer` and, while no station cooks the project, by name every station of the account
that is online; a phone is never offered. A station that cannot take the project keeps its line, its button disabled, with its
reason beside it: its engine (the `moteur` of its gist) is not one the project's `engines` allows, or it said it cannot take it
(it cannot read the repository, its folder holds another one…). Choosing a station writes the project (its name, repository,
code host and tickets' repository, never a path or a command) into that station's gist, `brigade-wanted.json`
(`app/src/stations/wanted.ts`), and withdraws it from every other station asked before, and from all of them when this computer
takes it: two stations are never asked one project. The station clones it and adds its line itself, within a minute, and the
tab says `Cooked by <station> · online`; what it refuses comes back in `brigade-wanted-refusals.json` and is said on the tab
(`<station> does not cook <project>: <reason>`). **`Add a server`**, folded under the top line and under the choice, gives the
one line that installs a station ([`installation-station.md`](installation-station.md)) with `copy`
(`app/src/vue/components/add-server/`). A gauge shows the account's GitHub quota (`app/src/quota-github.ts`). Stations are read
from their gists under your GitHub account every 30 seconds (`app/src/stations/`): a paired one always, one that is not paired
while it is online (an old gist of a station gone stays out). What this computer cooks comes **only** from
`<station dir>/kitchen/projects` (`app/src/workstation/kitchen-here.ts`, also read by the menu bar): no module of `app/src` reads
the old `<station dir>/projets` file, which the app neither changes nor deletes (`app/test/kitchen-here.test.ts`). `this computer`
is never the recommended choice for a project set to cook on a server; choosing it anyway first says that the server may still
cook the project and that it must be removed there before, then asks for a confirmation. Home, the rail, Stations, the menu bar
and the phone say the same thing (`app/test/station-truth.test.ts`).

A ticket's sheet details (`app/src/details-github.ts`, handler `lireDetailsDeFiche`) are read when the sheet opens: the issue, its comments, its timeline and its PR (history with dates, each step's tokens from the `spent:` labels the kitchen adds after a run — the rise is paid to the step that run worked in —, what it asks, what was done, the latest refusal while it applies, what it waits for, the epic, the engine that cooked it and its model when its `engine:` label names one), as plain text with no HTML or remote image. They are kept until the board's key for the ticket changes, never polled, not started during a quota pause, and a failed reading says `not read: …` so the sheet can offer a retry that reads again.

### Agents

Every agent of the kitchen, even when none is at work: manager, cook, pass, supervisor and closer, each in a raised block
with what it is for in one line, what it does now with its ticket (a ticket `taken` has a cook, a ticket `in-pass` has the
pass, an open closing issue has the closer) or `Idle for <duration>` since its last action, and its last five actions,
dated, in plain words (`parked #N for the chef`, `opened closing issue #N`), each opening its ticket on GitHub. All of it
is read from GitHub when the tab opens: the board, and the repository's latest comments, label events and issues, where
the agents sign what they do (`The kitchen's supervisor: …`, `taken`, `model:…`, a closing issue's mark, a merged pull
request). Nothing is read from the station and nothing is launched (`app/src/team-of-the-box.ts`, `app/src/vue/agents/`).

### Know-how

The entries of `.brigade/know-how.md`, read from GitHub by section, each with its source ticket; **Edit** and **Remove**
propose the change by pull request (`app/src/vue/know-how/`).

### Settings

One page over the rail, in two parts and a removal (`app/src/vue/settings/`). **In this app**, applied as soon as a control
changes, one row each (`app/src/vue/components/setting/`): the label in the bar, the two colors, `Menu bar` (`Notification
area` on Windows); every label starts with a capital. **In the repository**, shared by the project: the project sheet (`.brigade/fiche-projet.json`, eight items
and `Save`, `app/src/vue/settings/project-sheet.js`), shown only where the project's files can be read and the project has a sheet: with none, the part is absent (#6435). Last, `Remove from the app…`, which
asks `Yes, remove "<name>" from the app` first. A color warning is a line under its row ([colors](#a-projects-colors)). The
project's own settings change by pull request ([reglages.md](reglages.md)); the look is in [design.md](design.md).

## The second

Each project has a **second**: `claude` launched in the project's folder, in a real terminal on the right, with the second's
role appended to its system prompt (`app/src/second/role.md`, `app/src/second/launch.ts`) — nothing to type and nothing
written into the project's `.claude/`. It runs `claude --continue`, or `claude` when there is nothing to resume.

- **Hooks** the app gives it at each start: the chef's queue read from GitHub (`app/src/second/file.ts`), the command that
  parks or unparks a ticket (`app/src/second/parking.ts`), and the project's view when a message asks why things are blocked
  (`app/src/second/blockage-of-second.ts`).
- **The direction.** The product doc declared in the project's bindings holds a `## Direction` section: where the project is
  going, `### Next milestones` (ordered) and `### Out of scope`. The second writes it when it is missing and updates it with
  each of the chef's answers, in the same turn. On opening, when the rail and the backlog (open issues without `idea`)
  together hold less than about a week of work (an approximate estimate, from counting the open tickets), the second reads
  the Direction — the one reading its reflex mode allows — and, after the queue block, proposes the next tickets drawn from
  it (number, title, priority, one-line reason). It files them (`product` + `triage` + one `prio:`) only on the chef's yes.
  When the Direction does not say what comes next (no next milestone, or the current one is done), it asks the chef a few
  long-term questions at once (where the project goes, for whom, what comes after), writes each answer into the Direction
  and turns it into proposed tickets.
- **The proof of concept.** On a new project (an empty or nearly empty repository, the chef gives a brief), the Direction holds
  a `### Proof of concept` subsection (`End to end: <one sentence>`, then `- [ ] runs end to end`) that the second writes from
  the brief and shows to the chef. It files first the ticket that makes the thinnest version run end to end, including the
  `- **Play** :` binding of the project's `CLAUDE.md`. While the box is unchecked it proposes and files only tickets that bring
  the proof of concept closer, keeps a feature or polish request as an `idea` after saying in one line what it waits for, and
  does not run the size check. When the chef, having played the build, says it runs end to end, the second checks the box
  (`- [x]`) in the same turn and the size check applies again. A project without the subsection is unchanged.
- **The panel** is docked on the right, 360 px wide, folds and resizes, each project keeping its own
  (`app/src/vue/project/panel-second/`). While it only says `the second is opening…`, it is as narrow as its tabs and that line (#6435). Changing page, opening a shell or switching project never closes it.
- **`+ shell`** opens a persistent shell (`tmux`, or `screen`) on this computer; closing the app detaches from it and the
  next click brings it back (`app/src/persistence.ts`, `app/src/memories.ts`). `close shell N` closes it for good.
- **Buttons write, they do not send.** A button that carries a command into the second writes it without Enter: you read it
  and press Enter. The app does not read the terminal, so it writes after your typing and says so on the line under the
  tabs. A control character in what would be written refuses everything (`app/src/request.ts`, `app/src/input.ts`).
- Reloading the window (Cmd+R) keeps every terminal and their content; quitting stops the seconds and detaches the shells.
- A folder `claude` does not know yet asks for trust in the terminal itself.
- **Allowed engines.** A project may list in its `.brigade/kitchen.json` (`"engines": ["claude-subscription", "codex"]`, the ids of the
  station's settings) the engines allowed to read its code; without the key every engine is allowed. When the station's app engine is
  not listed, the app launches nothing in that project's folder — not the second, not a card's conversation — and the space says what the
  project allows and which engine the station has; it never falls back on another engine. A malformed value means no engine is allowed,
  and the space says what is wrong (`app/src/engine/allowed.ts`).

## A project's colors

Each project has a **tab color** (its tile) and an **accent color** (its space), drawn from a palette of sixteen colors
no two of which look alike, nor like a state color (`app/src/colors.ts`, `app/test/colors.test.ts`). They are drawn when the
project enters the file and written to `app.json` (`couleurs`). Settings shows each color worn, its dot and its name, and changes it with the palette or `other…`, folded behind `Change` and folded again by a choice (#6435), and a
color of your own that looks too much like another, like the cream that asks for a human, or that makes the text on its buttons hard to read, is said and kept.

## The kitchen's state in the menu bar and the notification area

On a Mac the app puts an icon in the menu bar, on Windows in the notification area, with one line — `3 cooking · 1 for you`
— and, on click, a menu of the questions waiting and `Open brigade` (`app/src/menu-bar.ts`, `app/src/tray/`). The
`Menu bar` setting turns it off. When this computer runs the background station, a process of the app's own binary
(`--tray-fond`) keeps an icon with the app closed, with `Open brigade` and `Quit the station…`, which asks first
(`app/src/tray-background/`).

## Updating the app

- **Installed.** The app checks the published `app-v<version>` releases at launch and every fifteen minutes, downloads a
  newer version and installs it on **Update now** or at the next opening (`app/src/update/`: `flux.ts`, `state.ts`,
  `installation.ts` on a Mac, `windows.ts` on Windows). One line at the top of the window says `Brigade X is running — Y is
  out` with where the update stands and **Update now**; where the app cannot update itself (a failed update, Android), it
  ends with **Download**, the package of this device (`app/src/vue/update/banner.js`, `app/src/update/opinion.ts`).
- **On the phone.** The Android app checks the same releases at launch and every fifteen minutes while it is open, for the
  newest one above its own version (the APK's, set by `app/packaging/android.ts`) that carries an `.apk`. The same line
  ends with **Download**, which opens that `.apk`'s direct link in the phone's browser (`app/android/web/pont.js`). A
  failed check shows nothing.
- **From a clone.** `npm --prefix app start` first moves the clone to its origin branch (fast-forward only), sets up the
  dependencies and Electron if missing, and says so (`app/src/launch.ts`, `app/src/catch-up.ts`).

## On the phone

The Android app opens on **Sign in to GitHub** (the device flow, the token kept in the phone's vault) and then reads the
chef's projects, rail and TODO from GitHub alone, with no station (`app/src/read-github-phone.ts`,
`app/src/vue/connection-github/connection-github.js`). It writes the chef's answers the way the desktop does
(`app/src/actions-github-phone.ts`), and a background poll every 15 minutes notifies a new card that awaits the chef, once,
and dismisses it when answered (`app/src/notifications-todo.ts`, `app/android/`). The phone adds no project: a project is
added from a computer.
**The phone's review card** (#6550): the card is the desktop's (#6549, `app/src/vue/design-review/design-review.js`) set for a phone. A review whose diagram is readable opens on that diagram, one side at a time (`Before` and `After`), the parts stacked in a column with their arrows turned down, a changed part outlined thick and marked `changed`, a new one `+ new`, a removed one dashed, struck through and marked `removed`; under it the one question, whose answers are large buttons that send the chef's answer, the recommended one first with its why, then `Refuse` and `Approve and merge`. `Full review` opens the review text and the screens under the diagram, `Back to the diagram` hides them again. A review with no readable diagram shows its text first and says why (`No diagram: …`). The diagram is drawn from the request alone, with no network and no case of one project.
**The phone's project list** comes from the shared list gist first (#5368, `app/src/shared-list/`, "The shared list gist" below). It finds the gist with the desktop's rules (`brigade.json` without `replaced`; several: the oldest, then the lowest ID) and only reads: it never creates a gist and never marks one `replaced` (its transport, `shared-list/transport-phone.ts`, throws on a write). It lists every project that is not `removed`, named by the phone's own GitHub access (`/repositories/<id>`), in the order (`rank`) and colors (first color the tab, second the accent) of `look-<id>.json`; a project with no look comes after those that have one. A repository the phone cannot read (404, 403) stays in the list as `repository-<id>`, with its reason and no rail. **With no shared gist the phone reads the old station gists exactly as before.** When GitHub cannot be reached it keeps its last list and says so. The gist is read at most once a minute, with its ETag, and never during a quota pause. Tests: `app/test/shared-list-phone.test.ts`.
The phone reads each project at most once a minute, like the desktop, and follows the desktop's quota pause
(`app/src/budget-github.ts`): once GitHub says the quota is used up until a time, no read leaves before it, whether it is
automatic or started by opening the app, each project keeps its last rail, and the view gets the time. The 15-minute
background poll keeps the same pause between its runs (`underThePause`, `app/android/web/sonde.html`).

## The skin

One visual language, dark, dressing the frame and never the content (`app/src/vue/tokens.css`). The rules are in `docs/design.md`: the app is the design reference, and the old mockups are gone. The new design tokens (`--surface-*`, `--line*`, `--text*`, `--human*`, `--size-page`, `--radius-card`) sit beside the old ones; only new screens use them.

- **Tokens**: every color, text size, spacing step and radius is a variable of `tokens.css`; nothing else writes one
  (`app/test/scales.test.ts`, `app/test/skin.test.ts`), and every `var(--x)` without a fallback is defined.
- **One button family** (`app/src/vue/components/button/`): recommended, secondary, quiet, danger; 32 px tall on a computer, 44
  px on a narrow screen. A tab, a tile, a switch and a row that opens an issue are not buttons of the family.
- **The board's card** (`app/src/vue/components/card/`): large, medium or small, as in "Rail" above. It is the only card of the
  app. `Awaiting others` draws each card with it: medium (large and with an `awaiting you` pill when the card asks the chef
  something without a TODO question), its number, its title, one line of words, at most one signal line, the `parked` line, then
  `awaits <logins>`; a click on the card opens its sheet. The answers kept after a card left TODO (`setTheCardsResolved` in
  `app/src/vue/vue.js`) are a large card with no title: the number, the question it asked, the text to copy or `dismiss`.
- **The TODO card** (`app/src/vue/components/card/todo.js`, the `todo` variant): the board's card with the body of one of four forms (spec 7.4, and
  `docs/design.md` section 3). A **question**: context, the choices (the recommended one first, with its reason), a field folded
  behind `answer in my own words`, `ask the second`, `Open on GitHub`. A **merge**: why it waits, the PR, the protected files by
  path, `Merge`, `Read the change` and a field to ask for a change. A **task** (`human`, read like `parked:chef` from the open issues, no comment needed): the title and `See what to do on GitHub`.
  **Sending** (`Sending "<answer>"…`), **sent** (a small two-line record: the answer, then where it stands) and **not sent**. The
  merge's PR and files are read from the kitchen's request (`card-todo.ts`, `fusion`); its lines are not shown.
- **Not sent**: `Nothing was sent. Your answer is still here.`, with `Try again` and `Change my answer`, shows only when the app
  knows that nothing was written (GitHub refused with a 4xx, or a read after a timeout found no comment). When something may be
  written (a timeout, a 5xx, a comment posted without its label change), the card says so with `Try again` only. A retry reads the
  issue's comments first (`attempts` in `app/src/board-actions/answer-github.ts`) and finishes only the missing step: **an answer
  is never posted twice**. The phone's answer goes through the same function.
- **Two fonts, embedded** (`app/src/vue/fonts/`): Archivo for the interface, JetBrains Mono for what is copied as is.
  Nothing is requested from the network.
- The shape of a dot tells its state before its color; a state word the app does not know is shown as is, with no color.

## The Help menu

The Help menu has one entry, `Ask, share and propose ideas (GitHub Discussions)`, which opens the repository's discussions in
the browser (`app/src/help-community.ts`).

## Launching and building

- **From a clone:** `npm --prefix app start` (Node 26 and `npm`; nothing else to install first).
- **Installed:** `npm --prefix app run dist` builds the package of the machine it runs on — a `.dmg` (Mac, Apple Silicon), a
  Windows installer, a Linux AppImage; the Android APK is built by `app/packaging/android.ts`. What each carries and how it
  is built and tested: [`app/packaging/README.md`](../app/packaging/README.md),
  [`WINDOWS.md`](../app/packaging/WINDOWS.md), [`LINUX.md`](../app/packaging/LINUX.md). Every merge on `main` that changes the
  app publishes an `app-v<version>` release (`publier-app` workflow). The builds are not signed.
- **Playing the current build:** a project declares ``- **Play** : `<command>` `` in its `CLAUDE.md` bindings: a command relative to the repository, no `..`, never run through a shell (like a tool's `command` in `docs/tools.md`). The app's `jouer` channel (`app/src/play.ts`) makes a fresh worktree of the base branch's head at the `Worktrees` binding (a second launch replaces it), prepares it with the `Setup worktree` binding, runs `Play` in it and answers launched or failed with a one-line reason, plus the commit; the last launched commit per project is kept in `played.json` beside the projects file. The chef launches it from the play-the-build card of the project's page (#6629, [TODO cards](todo-cards.md)), shown while the base branch has moved since that commit.
- The installed app reads `~/.config/brigade/` as it is, takes the `PATH` of your login shell (to find `claude` and `gh`)
  and carries its station's runtime and its own `node` (`app/src/locations.ts`).

## For app developers

| Action | Command |
|---|---|
| Tests | `npm --prefix app test` |
| Type check | `npm --prefix app run typecheck` |
| Tests and type check on Windows | the `app-windows` workflow (`.github/workflows/app-windows.yml`); a test that cannot run there is skipped with its reason, taken from `app/test/helpers/posix.ts` |
| Launch without consuming quota | `BRIGADE_CLAUDE_BIN="$PWD/app/test/aides/faux-claude.sh" BRIGADE_APP_CONFIG=<trial file> npm --prefix app start` |
| … and without your machine becoming a station | add `BRIGADE_APP_STATION=0` |

- **No build.** The main process is TypeScript run as is by Electron (its Node strips the types); the view is JavaScript
  checked by `tsc` (`// @ts-check`) that imports xterm.js through an import map — no bundler, no compilation step.
- **The size is capped**: `app/test/taille-de-app-src.test.ts` fails when `app/src` goes above 46,300 lines of code; the cap is
  counted like the kitchen's code (#4777, #5821): prettier-formatted, without comments or blank lines, so adding a comment
  never fails it. Prose (`.md`, `.txt`) and binary assets such as fonts and images are not counted.
- **Where the view's files live** (`app/src/vue/`): one folder per screen, and `components/` for every shared brick; nothing is loose at the root of `app/src/vue/` besides the view's entry (`index.html`).
- **Before writing a screen**, read the gallery's component page (`capture --gallery <dir>`, page `components`) and the list of `app/src/vue/components/`. A use similar to an existing one reuses its component. A new shared use creates its component in `app/src/vue/components/`, never inside a screen, and adds its states to the gallery's component page.
- **A card of the app is a variant of `components/card/`** (board, held, opened, TODO, project): a cook adds a variant to that component and never writes a second card.
- **No test launches Electron.** `main.ts` and the view only wire things up; the view is played against a fake document
  (`app/test/helpers/false-vue.ts`) and a fake bridge, and the skin is read rule by rule. What gets painted is seen by
  launching the app, or from the screens of `scripts/capture-ecran/`.
- **`BRIGADE_CLAUDE_BIN`** replaces `claude`, **`BRIGADE_GH_BIN`** replaces `gh`, **`BRIGADE_APP_CONFIG`** replaces the path
  of the projects file; none has to be set for real use. `BRIGADE_APP_STATION=0` keeps the open app from being a station.
- **A project whose kitchen cooks on this computer launches real cooks** as soon as the app is open and the project has a
  ticket ready, on your quota. To try without: use the stand-in `claude` above and a trial file whose projects have no
  station on this computer.
- **Shift+Enter inserts a line break** (the view writes `ESC` + `\r` into the second, a quoted line break into a shell), and
  Option/Cmd/Ctrl + arrow or ⌫ move and delete as in a terminal.
- **node-pty** is the only native module. It ships compiled for macOS and goes through N-API; on Linux the tests on a real pty
  are skipped and say so.

### The shared list gist

One secret gist on the user's GitHub account holds the list the devices share (design: `docs/superpowers/specs/2026-12-01-shared-config-design.md`, "What the gist holds"). `app/src/shared-list/format.ts` is pure (no `node:` import, so the phone bundles it): the formats of `brigade.json` (format version, the marker that identifies the gist, `replaced`), `project-<id>.json` (`removed`; no station yet) and `look-<id>.json` (colors and rank only), strict parsing (every field checked, unknown fields ignored, 4 KB per file), and the rules for several gists. `app/src/shared-list/gist.ts` is the logic over an injected transport (list, read with an ETag, create a secret gist, update named files); `transport-gh.ts` is the desktop's, through the device's `gh`. Tests: `app/test/shared-list.test.ts`.

#### The first preparation of the list (migration step 2)

On the first start after the update, if the account has no shared gist, the app prepares a list (`app/src/shared-list/migration.ts`, shown by `app/src/vue/migration/`) from three sources, all read only: this computer's projects (`app.json`), its own station's file (`<station dir>/kitchen/projects`), and the old station gists the phone reads (`brigade-projets.json`, `brigade-selection.json`). Each repository becomes GitHub's numeric ID with this device's own `gh` access, so a repository written twice, or in another case, is one project. The screen is grouped: **Ready**, then a yellow **Cannot be read** group (a 404, or a name that is not `<owner>/<name>`), each row with a tag for its source. A source that cannot be read is said on the screen, not left out silently. The screen says that confirming moves no project to another station. **Confirming** creates the gist with one `project-<id>.json` per ready project: its ID only, no name, no station. **Cancelling** writes nothing, and the screen comes back at the next start. The old gists and the station's file are never changed or deleted. A user with nothing to migrate sees no screen: the gist is created when they add their first project. Tests: `app/test/shared-list-migration.test.ts`.

- **Finding it** lists the account's gists and keeps those with `brigade.json` without `replaced`. **Several:** the oldest, then the lowest ID; the files only the others have are copied into it, the others are marked `replaced`, the result carries a notice, nothing is deleted.
- **Creating** happens only at the first write, then the gist is found again (another device may have created one at the same time).
- **Writing** updates only the files it names; the transport cannot delete a file. Removing writes `removed`; a missing file is an error.
- **Replacing a leaked gist** copies every file to a new secret gist, then marks the old one `replaced` without the new link.
- **Reading** happens at most once a minute per device, sends the ETag (a 304 costs nothing) and never runs during a quota pause.
- Files are built from fixed fields, and `<id>` is GitHub's numeric repository ID: no repository, client or person name, secret or token is written. Nothing from the gist reaches an agent, a prompt, a file, an environment variable or a command argument.

#### The desktop project list follows the gist (#5365)

Direction: `docs/captures/5361/direction.md` (B). `app/src/shared-list/follow.ts` keeps what the desktop read last; `repositories-gh.ts` turns an ID into a name, and a name into an ID, with this device's own `gh`. `main.ts` reads every 15 seconds; the gist's own rule (once a minute, ETag, no reading during a quota pause) decides whether a call leaves.

- **Adding** a project in the app (the one existing flow, `first-launch.ts`) also writes `project-<id>.json` (`removed: false`, **no station**) with the repository's numeric ID; on an account with no gist, the gist is created. A write GitHub refuses is tried again at the next reading. What cooks the project does not change.
- **Removing** ("Remove from the app") first writes `removed` for that ID (the file stays); with GitHub unreachable nothing is removed, and the gesture says why. A project that is not in the gist is removed from the file as before.
- **A project of the gist with no folder here** shows at the end of the project bar, quiet, with the tag "no folder on this computer". Its name is read by this device's own access, never from the gist. A repository this device cannot read (404) stays in the bar as a yellow entry that says 404 and shows its ID, not a name. Clicking either says so; no clone is made until the project is needed. A custom name or acronym stays in the projects file. A gist project that matches a project of the file (by its `depot`, or by its name when it has none) is the same project, shown once.
- **GitHub cannot be reached:** the bar keeps its last list, and a yellow "not up to date" tag gives the time of the last list read.
- Tests: `app/test/shared-list-follow.test.ts` (two devices on one fake GitHub).

**Colors and order follow the user** (`app/src/shared-list/look-sync.ts`, #5367). Changing a project's colors (`app/src/colors.ts`) or the order of the bar writes `look-<id>.json` and nothing else: never `project-<id>.json`, never the station. The file holds the two colors (tab, accent) as `#rrggbb` and the project's rank in the bar; no name. `<id>` is the repository's numeric ID, asked of GitHub through `gh` for the project's `depot` (a project with no `depot`, or whose ID cannot be told yet, writes nothing).
- **Reading** (at the start, then every minute, through the gist's own throttle): the colors and order found are applied to the projects file here through the same writes as a change made by hand, which write nothing back. A project the gist has no `look-<id>.json` for keeps its colors here, and its look is written for the other devices.
- **Offline:** a change that GitHub cannot receive waits in memory and is written at the next tick once GitHub can be reached. While it waits, the older look read from the gist is not applied over it. Unlike a change of station or a removal, colors and order may wait for the network. The queue is not kept across a restart: the projects file is the truth, and a look the gist lacks is written again at the next reading.
- Tests: `app/test/look-sync.test.ts` (two devices on a fake GitHub).
