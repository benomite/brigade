# The runtime: the kitchen

The runtime is one program, the **kitchen** (`runtime/src/kitchen/main.ts`). One loop serves every project of a
station: at each turn it reads GitHub, decides, and launches agents — cook, pass, manager, supervisor — whose
instructions are prompts (`agents/kitchen/`). It lives in `runtime/`, runs on Node 26 with no build and no run-time
dependency. Design and reasons: [`2026-11-26-agents-in-prompts.md`](../superpowers/specs/2026-11-26-agents-in-prompts.md).

**Open this page first, then only the page of your part.**

| Page | What it holds |
|---|---|
| [`mac-new-kitchen.md`](mac-new-kitchen.md) | The kitchen on a Mac: declaring a project, what Claude Code's sandbox needs, what happens without it |
| [`bac-a-sable.md`](bac-a-sable.md) | What an agent may do on the network, on Linux (`bwrap`) and on macOS (Claude Code's sandbox) |
| [`isolation-and-network-filter.md`](isolation-and-network-filter.md) | The rule: isolation and the network filter on every station, and the lethal trifecta reason |
| [`adversarial-tests.md`](adversarial-tests.md) | Each hostile ticket repository case and the test that covers it, for the security review |
| [`simulation.md`](simulation.md) | The kitchen against thousands of random sequences of events: the worlds, the rules it must always keep, the faults put back as proof, how to search |
| [`conversation-channel.md`](conversation-channel.md) | The second's conversation with the chef: one secret gist per project that the station, the computer and the phone all read; its files, states, claim rule and reading rule |
| [`the-station-second.md`](the-station-second.md) | What the station does with the second: reads the channel, claims a message, runs a turn in its own copy with the second's role and hooks, writes the answer or `failed` |

## The services

`runtime/src` is one folder per service, and nothing loose at its root. Each service has one interface,
`<service>/index.ts`: what it offers, said by the names and types of its exports alone, with no comment; its other files
are internal.
**Read an entry point and the interfaces it names first** (`kitchen/main.ts` for the kitchen, the table of entry
points below for the other programs): an entry point imports interfaces only, so that reading tells how the program
works. Open a service's internal files only when your ticket touches that service.

| Service | What it holds |
|---|---|
| `kitchen/` | The loop: `main.ts` (the entry point), a project's turn (`kitchen.ts`), the policy (`decide.ts`), the agents' prompts, runs and answers |
| `supervision/` | What the kitchen watches of itself and of its station and tells once: a failed or stuck take, a step that keeps failing, a full disk, a sleep or a lost network, an update that came back |
| `epics/` | Epics and the manager's split: an epic's branch, its children, its CI, its final pull request |
| `ci/` | A delivery's and the base's CI: the logs a cook gets, the tries, a red read against the base's, a CI missing or stuck, a red base rerun |
| `repositories/` | A ticket's own repository, from its take to its delivery and its sweep, and the pass's repository |
| `design/` | The review a human judges and the pass's proof: the chef's approval, the proof tool's run, `.brigade/kitchen.json` on the base |
| `ticket-store/`, `code-host/` | The two services the kitchen runs on, and the only places that call GitHub or GitLab: their providers are folders of their own (`github/`, `gitlab/`); see [`../seams.md`](../seams.md) |
| `engine/` | What runs an agent: Claude (its subscription or an API key) and Codex, each in a folder of its own; see [`../seams.md`](../seams.md) |
| `launch/` | How the kitchen launches an agent, a proof tool or a ticket's git in the agents' enclosure |
| `bac-a-sable/` | The agents' enclosure: what an agent may do and reach, and the hooks that let a cook run its checks |
| `station/` | The station's network gates, the only way out (`tenir-portes.ts`), and the allowlist the kitchen publishes for them |
| `relay/` | The relay that carries each agent so it outlives the kitchen (`relais.ts`), and the masks of secrets and credentials |
| `tools/` | The project's tools a cook calls by name (`tools/ask.ts`), and whether a station can run a ticket's tools |
| `closing/` | The closer, the kitchen's periodic closing pass |
| `lock/` | One station per project: the station's ID and a project's lock |
| `mise-a-jour/` | The station's update (`main.ts`), and the kitchen saying it is in service |
| `connexion-max/` | The installer's Max connection of the station's account (`connecter-cli.ts`) |
| `account/` | What a station publishes of itself on its account |
| `second/` | The station's second: it answers the chef from the project's conversation channel when the computer is off (`second-of-project.ts`; see [`the-station-second.md`](the-station-second.md)) |
| `shared/` | What every service uses and the app reads alike: launching with no prompt, the kitchen's git, state files, projects, labels, trust, the design review's files |

`runtime/test/services/services.test.ts` fails, naming the file, when a file sits loose at the root, a service has no
interface, an interface holds a comment or code, a service imports another
service's internal file, or an entry point imports anything but interfaces. A service that a small program loads (the
gates, the update, the hooks) never imports the kitchen's services: its program would load the whole kitchen.

## What runs

| File | What it does |
|---|---|
| `kitchen/main.ts` | The entry point: reads `<BRIGADE_STATION_DIR>/kitchen/projects` at every turn and runs one turn per project; each project takes its turns on its own |
| `kitchen/project-turns.ts` | Each project's turns run on their own (#6153): at each round every project whose last turn has ended starts a new one at once, so a slow turn (a proof waiting on its setup, a long GitHub read) never delays another project's. A project whose turn still runs is skipped. When a round starts another project's turn meanwhile, the late one logs `turn still running since <time>` and each turn that starts logs `turn taken at its usual pace, while <project> (since <time>) is still in a turn`, so the station's journal shows their pace; a lone project's long turn logs nothing more. A turn still running after 30 minutes (`TURN_LIMIT_MS`) is stuck on a call that never answers: it logs `turn running since <time> never ended: left behind, the project takes a new turn`, and the project takes a new one, so its in-pass tickets get their pass (#6213). Those 30 minutes count from the station's last return from a sleep or a lost network at the earliest (`supervision/station-pause.ts`, #6278) |
| `supervision/station-pause.ts` | A computer whose station sleeps or loses its network pauses instead of failing (#6278). A sleep is a round of the kitchen more than 2 minutes (`SLEPT_MS`) later than its pace: it logs `the station slept from <time> to <time>: that time counts toward no limit, and what failed meanwhile is made again`. A lost network is the station's resolver no longer finding `github.com` once it has found it (a station that never could, behind its gate, is never paused for it): the kitchen logs `the station has no network: its kitchen pauses, and nothing counts until it is back`, takes no turn of any project until it is back, then logs `the network is back, lost since <time>: the kitchen takes its turns again, and what failed meanwhile is made again`. A limit counts from the last return from such a pause at the earliest (`afterAwake`, `awakeSince`): a step of the turn (`kitchen/bounded.ts`), a turn (`TURN_LIMIT_MS`), a proof's deadline and the age of a pass's answer (`kitchen/stale-pass.ts`). What failed across one counts no try, parks nothing and files nothing: a take (`supervision/take-failure.ts`, within the last 10 minutes, its slowest step) is tried again at the next turn; a cook or a pass whose run ended in failure is dropped (`<run> ended in failure while the station slept or had no network: dropped, no try counted, its ticket is taken again` or `judged again`), its ticket taken or judged again; a proof's side that failed opens no repair ticket and no kitchen defect, tells nothing and sends nothing back, and the proof is made again |
| `second/station-second.ts` | The station's second (#6405): each turn of a project, claims a waiting message of the chef in the project's conversation channel and runs one turn of the second in its own copy; see [`the-station-second.md`](the-station-second.md) |
| `second/station-file.ts`, `second/station-parking.ts`, `second/station-tickets.ts` | The station's second's hooks, through its settings (`SessionStart`) and its queue: the chef's queue, the parking command and the command that files and labels tickets; they read the rail through the ticket store, so they are not among the entry points that load none of the kitchen |
| `kitchen/kitchen.ts` | One turn of a project: reads what finished agents left, reads GitHub, decides, acts (merge, try count, places, risk zones) |
| `kitchen/decide.ts` | The whole policy as one pure function: from GitHub's state and the running agents, the gestures of the turn |
| `code-host/registry.ts` | The `gh` transport, and the kitchen's gestures: the ticket store and the code host side by side |
| `ticket-store/`, `code-host/` | The two services the kitchen runs on, and the only places that call GitHub: an interface in Brigade's words each (`store.ts`, `host.ts`) and its GitHub adapter (the folder `github/`); a gate fails any other file that calls GitHub for an issue, a label, a pull request, a run or a check. The gestures: [`../seams.md`](../seams.md) |
| `kitchen/agents.ts` | The agents' prompts and what their answers ask for |
| `kitchen/final-answer.ts` | What the kitchen reads in an agent's answer (`VERDICT:`, `DEPENDS:`, `PARK:`, `DONE:`, `SKETCHES:`, the manager's and the supervisor's JSON), and which answer it reads: a background command that ends after an agent's final answer starts one more turn, so the newest answer holding something the kitchen reads counts alone, and with none, all the answers are kept, oldest first. A short reply never replaces a report. The same rule for every role, with the same parsers (#5101) |
| `kitchen/runs.ts` | Each agent run is a folder under the project's state, launched through the relay (`relay/relais.ts`): it outlives the kitchen, and a restarted kitchen finds it again. A run that ends while a turn is under way keeps its place until the next turn reads its outcome: nothing is launched over it (#4967) |
| `shared/projects.ts` | The projects file |
| `shared/design/review-file.ts` | The design review's setting (`readSettings`), `review.json` and `sketches.json` (`parseReview`, `parseSketches`), the hash of what the chef sees, and the request and answer markers. No `node:` import: the app uses it too |
| `design/settings-of-base.ts` | Reads `.brigade/kitchen.json` on the base branch: missing is `auto`, a failing Git command is unreadable (nothing merges), logged once |
| `design/captures.ts` | A delivery's proof, checked before the pass (`checkCaptures`, `capturesGate`): the pass made it (`design/proof.ts`), and `docs/captures/<n>/review.json` and its PNG files are read from the proof's own commit `refs/brigade/proof/<n>` in the clone (never a worktree), must be valid (PNG signature, mode `100644`, 1 MB at most, no link) and made at this very head (`source`): any other head has the pass make it again. No cook is sent back for a proof. Off in `auto`. Agents' design rules: `agents/kitchen/design-{cook,pass,manager}.md`, added to the prompts in `chef` only. In `chef` it also checks a round of sketches (`checkSketches`: `docs/captures/<n>/sketches/` holds `sketches.json` and the PNG files it names, and nothing else differs from the base) and what a delivery leaves after a choice (`checkChosen`: no `sketches/` folder; an epic's choice ticket also `direction.md` and `direction.png`, which the epic's captures ignore), and counts an epic's final PR without captures as one of its tries (#4908) |
| `design/proof.ts` | The proof of a delivery, made by the pass (`proofMaker`, called before the pass starts; its tool runs in the background: a turn does not wait for it, the review stays held (`review held back … its proof tool still runs`) while the project's other tickets are taken, judged and merged, and the turn after it ends uses what the tool drew, #6153; a project's proofs run one after another, in the order asked, each deadline counted from its own start, never from its wait, and the base is drawn once per base commit in the project's one base folder, `<worktrees>/base`, every delivery on it compared with that render, #6259): when a delivery changes a file a review covers whose `proof` names a project tool (`capture` for the old `design` key), the kitchen runs that tool (`<command> --gallery <folder>/.brigade-proof`, one PNG per screen) on the base and on the head, in the agents' enclosure (`launch/proof-run.ts`), keeps the screens that differ byte for byte, and commits them as `docs/captures/<n>/` at `refs/brigade/proof/<n>` (here and on the remote). A tool that cannot render here (no display or GPU) writes why in `<folder>/.brigade-proof/no-display.txt` and exits 0: the proof then has no screens and a `reason` that starts "No display to render this delivery" (300 characters of the file, hidden characters made visible); `checkCaptures` reads it as `unseen` (as an epic's bad captures), not `no-change`, so the pass is told not to refuse for it and the delivery waits for the design review's judge (the request says it changes screens no display could render, with the reason, in one line that the chef's card shows; an empty file still counts, and a request whose proof is missing or out of date names why too, #6240) instead of merging or being parked for the supervisor A tool that fails on the base is never a «no display»: the ticket says so once and nothing is judged blind; the proof is made again when the base or the delivery moves. Nor is it left to wait or to the chef (#6127): the kitchen puts a ticket on the rail to repair the tool (`fire`, `prio:0`, `proof-repair`), one per reason (its title, the reason up to how the program ended); a failure that only the kitchen's folder makes (`ERR_MODULE_NOT_FOUND`, a module or package not found, its install of the dependencies failing) is no project's to repair: that ticket goes on Brigade's own repository (`fire`, `prio:0`, `kitchen-defect`, one per project and kind), with the project and what the tool said in its body (a private project's name and words never: `brigadeRail` reads whether it is private), and the delivery's comment and card name it (`its screens wait for benomite/brigade#N`), never asking the chef to repair the kitchen (#6247); that ticket is never filed twice: once closed, a proof that fails the same way on a station that runs its fix (its version, `0.<date>.<time>+g<commit>`, built after it closed; out of a package, the kitchen started after it closed) reopens it, back on the rail (`fire`) with the new failure in a comment, never parked nor asked of the chef, while on a station that does not run its fix yet it is only named; the install of a fix restarts the kitchen, which makes the proofs of the cards waiting without screens again with no gesture (`proofAgain`, #6275); blocks the delivery by it (a GitHub "blocked by" link, which its card shows) and names it on the ticket; the delivery is judged once the repair is merged, and the repair's own proof is its head alone (every screen new). With no rail to put the repair on, nothing is held: the pass is launched with an unseen proof that says why (#6128). The folders it runs in are prepared by the base's `.claude/brigade/worktree-setup.sh` (as a cook's worktree is), run in the tool's enclosure with the hosts of the proof tool only, and by nothing else (#6116, #6341). A station without the tool's capability or secret says so on the ticket, once, naming it, and the delivery gets no pass and no merge (at most 12 screens, 1 MB a PNG, `LIMITS.proofSeconds` a run: `shared/design/limits.ts`). A card waiting for the chef whose proof says "No display" only because its tool failed on the base (a proof made before #6116) goes back to the pass at each turn (`proofAgain`), with no gesture from the chef (so does any card whose proof shows no screens when the kitchen restarts, the box may now draw, and a card whose request showed no image when its branch takes a commit that changes `docs/captures/<n>/`, once per head, #6250): its proof is made again, and the chef is asked again with the before and after images; if the tool still fails on the base at that head, the proof's reason and the new request say "The proof was not made" and why, never "no display" (`mergeOrAsk` asks again when that reason changed). A proof whose tool wrote `no-display.txt` is left as it is (#6126) |
| `ci/no-ci.ts` | The issue opened when a project's pull requests have no CI |
| `supervision/disk-watch.ts` | The issue opened, once for the whole station, when its disk is nearly full, or a take fails on a full disk (#6145); it lists what the station cleans by age and what still grows (#6280) |
| `ticket-store/github/kitchen-defect.ts` — reviews' images | The share of a project's reviews that reach the chef with their images (#6276, `watchReviewImages`, once a turn): for a project whose review names a proof tool, at most every half hour, the kitchen reads the trusted comments of the last day (`saidSince`) and tells what each of its review requests showed by `imagesOf` (`shared/design/decisions.ts`, which the app reads alike): images, or none and why (the proof's reason the request gave; a risk zone or a release alone is not counted). When at least two came without and they are most of them, that is one kitchen defect on Brigade (`fire`, `prio:0`, `kitchen-defect`, titled `Most reviews of <project> reach the chef without images`), with the count and each reason, never one per review: an open one is not filed again, and once one is closed only the reviews asked since count. A private project's defect names neither the project nor what it said. A count that fails or hangs is logged and holds nothing (bounded, #6231) |
| `design/chef-approval.ts` | The chef's approval: what an answer approves, what change it covers, the request, the merge on the exact head (a risk zone). A delivery whose screens change is asked as a design review: one request listing the screens, the protected files and the release; the captures and the fingerprint are read again on the head just before the merge (#4907) |
| `shared/design/decisions.ts` | `reviewState` (ask, wait, approved, send-back, from the trusted comments and the current `pr`, `images` and `change`) and `requestBody`. Only the app's `brigade:design-answer` naming the current values counts: `merge` and `gesture=merge` never approve a design review. A send-back gives a lone ticket's cook the chef's words (no try counted) or opens one child on an epic; the kitchen's `The kitchen: the chef asked for a change` comment records it, so a new request follows only a new version (#4907). An approval names the commit the pass judged (`head` of the request): the kitchen merges only a commit the pass judged, with the CI read for that same commit (the PR's `head` must be it, else it waits). A branch that moved since is judged again by the pass; the chef is asked again only if its images or its change differ (#5124). `sketchesState` reads a round of sketches: asked, chosen (with the chef's words) or others; only an answer naming the latest request's `images` counts (#4908). Both read through `standingReview`, which the app uses too (#5129): the design request standing and its latest valid answer. A newer request to the chef of any kind (a design request, a `Parked for the chef` comment, a risk zone's merge request) replaces the older one; a refusal by the pass or an applied send-back ends a review request, not a round of sketches. For `sketchesState`, a newer request replaces a round still waiting, never a direction already chosen: the choice stands, closed to later answers, so an epic's choice ticket still needs `direction.md` and its sketches are not asked again |
| `ci/red-against-base.ts` | A red CI read against its base's: the tests only the ticket fails, or a wait for the base with no try counted (#4924) |
| `kitchen/kitchen.ts` — disk | Under 500 MB free on the state volume no agent starts, and the station says "disk full" once (#6144) |
| `supervision/station-disk.ts` | A take that hits a full disk (ENOSPC, or git failing to write a ref lock) reclaims space (worktrees of closed tickets, `git gc`) and retries once; it counts no try and parks nothing, and a disk that stays full raises one `STATION ALARM` line (#6143) |
| `repositories/worktree-sweep.ts` | Every ten minutes, removes the folders of closed tickets and the files beside them (`<n>.tools.json`, `<n>.ci`, `review-<n>.commit`; the older names, ending in the code host's name, are swept too), then prunes the clone's worktree list if it removed one (#4658, #6145) |
| `lock/station-id.ts` | The station's own random ID (`stationId`), which its projects' lock will name (#5148). It lives in `<BRIGADE_STATION_DIR>/kitchen/station-id.json` (`{"format":1,"id":"<32 hex>","machine":"<64 hex>"\|null}`, mode `0600`), created once and whole, so a restart or two first starts at once keep one ID. `machine` is a SHA-256 of what identifies the computer (Linux: `/etc/machine-id`; macOS: `IOPlatformUUID`; Windows: none), never sent anywhere nor logged: a station folder copied to another computer gets a new ID, and the old file is kept as `station-id.copied-<time>.json`, with one log line. A computer that cannot be identified, on either side, keeps the ID. An unreadable or invalid file (broken JSON, an invalid ID, a link, a folder) is an error, never replaced by a new ID. The kitchen reads it when it starts: a problem is logged once, and every project is still served. `lock/` is a risk zone |
| `lock/lock.ts` | A project's lock (#5149): `readLock` reads `refs/brigade/station` on GitHub with `git ls-remote`, `moveLock` moves it with a lease on the exact commit read, and `markOf` gives the commit that names a holder. See "One station per project" |
| `lock/project-lock.ts` | What a station knows of one project's lock (`projectLock`): taken if it has never existed, `held`, `elsewhere`, `stopped` or `unknown`, logged when it changes (#5149) |

The design review's spec is [`2026-11-29-app-design-and-review-design.md`](../superpowers/specs/2026-11-29-app-design-and-review-design.md), its plan [`2026-11-29-app-design-and-review.md`](../superpowers/plans/2026-11-29-app-design-and-review.md). The whole circuit (sketches, review, send-back, epic, `auto`) is run by `runtime/test/design/circuit.test.ts` on one fake GitHub shared with the app's `readDesign` and `answerDesign`; the fake (`runtime/test/support/fake-kitchen.ts`) is the kitchen tests' own.

Each service stays under a ceiling of code lines of its own, and so does what a cook reads first, the entry points and the interfaces (`CEILINGS` and `FIRST_READ_LIMIT` of `runtime/test/kitchen/taille-du-code-atteint.test.ts`). A delivery never raises a ceiling: over it, the test names the service, by how many lines, and its biggest files, and the delivery deletes code in that service (dead code, duplicates, special cases). A new service gets its ceiling in the same table, at its size plus a small margin. A code line is counted after automatic formatting (prettier, 80 columns), without comments or blank lines (`runtime/test/kitchen/code-lines.ts`): packing lines or removing comments changes the count by nothing, and a comment costs nothing (#5821). A provider adapter, a folder `<service>/<provider>/` of `ticket-store/`, `code-host/`, `engine/` or `account/` (`ticket-store/github/`, `code-host/github/`, `engine/claude/`), is outside its service's count and has a ceiling of its own, 2,400 lines of code per provider and per service, which the same test checks and, when it fails, reports with the adapter's name, its total and its biggest files. So a service stays the same size whatever the number of providers; the seams are in [`../seams.md`](../seams.md).

A pull request that changes a file a size test counts (`// gates: compte <path>` in its header) plays it on the result of merging it into its base: the `taille` job of `tests.yml` runs `.claude/brigade/taille-de-la-fusion.sh` (#4952).

The rest of `runtime/src` is only what the kitchen imports, directly or not, and the programs the kitchen, the package's systemd units and `installer-station.sh` launch beside it. `runtime/test/kitchen/fermeture-des-imports.test.ts` fails when a
file of `runtime/src` is not reached from `kitchen/main.ts`, the providers' registries (`code-host/registry.ts`, `engine/engines.ts`: an adapter they name is reached), an `ExecStart` of `runtime/paquet/systemd/` or the installer's Max connection (by an import, a `new URL("./x.ts", import.meta.url)` or a quoted sibling name):

| Entry point | Launched by |
|---|---|
| `relay/relais.ts` | the kitchen, for each agent |
| `engine/` | the kitchen, for every agent it starts (`launch/kitchen-launch.ts`), the answers it reads (`kitchen/runs.ts`) and the quota it counts (`kitchen/run-cost.ts`): the engine seam, Claude's adapter in `engine/claude/`; see `docs/seams.md` |
| `station/tenir-portes.ts` | `brigade-station-porte.service`: the station's network gates |
| `mise-a-jour/main.ts` | `brigade-station-mise-a-jour.timer`: the station's update |
| `connexion-max/connecter-cli.ts` | `installer-station.sh`, under Linux: the Max connection of the station's account |
| `bac-a-sable/crochet-bash.ts`, `bac-a-sable/crochet-brigade.ts` | the agent's hooks, through its settings |

## Declaring a project

One line per project in `<BRIGADE_STATION_DIR>/kitchen/projects`, read again at every turn — no restart:

```
<name> <owner/repo> <base> [PLACES=<n>] [CLONE=<path>] [TICKETS=<project>]
```

- `PLACES` is the number of cooks at once (4 by default).
- `CLONE` points at an existing clone; without it, the clone is `<BRIGADE_STATION_DIR>/<name>/depot`.
- The project's state and its agents' runs go to `<BRIGADE_STATION_DIR>/kitchen/<name>/`. Its worktrees go beside its clone, on every platform: `<dirname of CLONE>/.brigade-worktrees/<name>/`, never under `BRIGADE_STATION_DIR` (on macOS the sandbox forbids a cook that folder, so it could not write in its worktree there).
- Each ticket's folder, `<worktrees>/<n>`, is a repository of its own (#5218, design: `docs/superpowers/specs/2026-12-02-ticket-repos-design.md`): made by the kitchen in an empty folder, it borrows the clone's objects (`objects/info/alternates`) and shares nothing else. An agent writes in its own folder and reads the clone's `objects`, read-only (`launch/cloison.ts` on Linux, Claude Code's sandbox on macOS, where only its folder is writable): never the clone's `config`, `hooks` or references, nor another ticket's folder.
- A closed or merged ticket keeps no worktree: the kitchen sweeps the worktrees folder every ten minutes and removes those of closed tickets, with the files beside them (not one in the kitchen, not one it cannot read). The station unit has a `/tmp` of its own that outlives its restarts: `/var/cache/brigade-tmp` (`CacheDirectory`, `0700`, the account's) mounted on `/tmp` (`BindPaths`), cleared of what has not been used for ten days by `systemd-tmpfiles` (`/usr/lib/tmpfiles.d/brigade-station.conf`). Each package update restarts the unit, and its agents keep running (`KillMode=process`) with their Claude Code roots in that `/tmp`: the `PrivateTmp=yes` it had before was emptied by systemd at each stop, under them, and Claude Code then refused every command of every running agent (`task output swap refused`, #6132). Each of those instances left its own `/tmp/systemd-private-*-brigade-station.service-*` behind (13 GB in a day on 2026-12-21): the same tmpfiles file removes them at the machine's start (`R!`), when no agent can hold one (#6145).
- That `/tmp` is every agent's, of every project: Claude Code would keep the outputs of all their commands under one `/tmp/claude-<uid>`, and when that folder goes or is replaced under a running agent, Claude Code refuses each of its commands from then on, even once the folder is back (`task output swap refused (tasks dir moved or linked)`, #5156). In bwrap, each launch gets its own root instead, `CLAUDE_CODE_TMPDIR=<tmp>/brigade-cc/<kind letter><hash of its folder>` (`runtime/src/launch/agent-temp.ts`): made empty at each launch, `0700`. It is the agent's `TMPDIR` too, so what its commands and tests write in their temporary folder lands there, and its relay (`relay/relais.ts`) removes it, with all it holds, once the agent is dead (only a folder of `<tmp>/brigade-cc`, never through a link), whatever became of the kitchen that launched it (#6145): the station's `/tmp` does not grow with the agents it ran, nor with its restarts. The gates' turn lock stays common to the box (`.claude/brigade/gates.sh` takes it in `<tmp>`, above a `brigade-cc` root). Nothing is made or removed through `<tmp>/brigade-cc` unless it is a real folder, the runtime's own, that resolves to its place: a launch first removes a link or a file found there (never what it leads to) and launches nothing otherwise; the relay removes nothing through a link. On macOS, Claude Code's sandbox keeps its own.

What the project's base branch declares, read before each turn:

- `.brigade/kitchen.json` — its reviews, `{"reviews": [{"paths": ["runtime/"], "proof": null, "judge": "chef"}]}`: a pull request that touches the paths of a review waits for its judge (the chef's merge); `"epic": true` covers an epic's pull request as a whole; a `proof` names a tool (`"capture"`) the pass runs for the judge. The old keys `risk`, `release`, `design` and `screens` are translated to reviews on read ([`../reglages.md`](../reglages.md)). A file missing from the base
  is the defaults. If Git cannot read the file, or its JSON is invalid, no pass starts and nothing merges in that project
  (a cook still starts) until it is fixed; the reason is logged once. A pass that was running then merges nothing: its
  ticket stays `in-pass` and is judged again (#4905);
- `.brigade/tools.json` — its tools; the hosts of those without a secret are its network allowlist (see [`bac-a-sable.md`](bac-a-sable.md)). The
  kitchen publishes it to `<BRIGADE_STATION_DIR>/kitchen/<name>/network.json`, where the station's gate reads it.

## On GitHub

The kitchen keeps no memory: a restarted kitchen reads the same state and decides the same thing. A ticket's state
is its labels: `fire` (ready), `taken` (a cook works on it), `in-pass` (its pull request is judged), `parked` and
`parked:chef` (it waits; `approved` beside `parked:chef` means the pass approved its pull request, which waits for the
chef's merge), `try:<n>` (the number of cooks that tried it, three at most), `prio:<n>`, and `idea`, `epic`, `human`
(never taken). A ticket waits for the open tickets its body names with `Depends on #N`, and an `in-pass` one is not judged
while one is open (#6127). Only tickets from the
repository's writers, labelled `accepted` by one, or the repository's own publication alert (opened by GitHub Actions,
titled `publier-app: <tag> was not published…`, or its watcher's exact
`publier-app: the app was not published, a build failed or got no runner`, #5577) are taken (`shared/trust.ts`). A `fire` ticket skipped for its
author says so on its board card (`not taken: author not trusted`).

A cook's finished delivery is published by the kitchen: it pushes the branch, then opens the pull request (or puts the
report in the open one's description). The delivery is first kept in the project's state, `kept/<n>.json` (its commit,
its base, the cook's report, its failed attempts, the last error, whether the push already worked), so a push or a pull
request that fails costs no cook (#4880). At each turn, and after a restart, the kitchen retries only the step that failed:
once the push worked, only the pull request; a pull request `gh pr create` opened despite its error is the one the retry
uses, never a second one. Meanwhile the ticket is neither taken nor requeued. A push the remote refuses for what the branch
holds (`[rejected]`, `[remote rejected]`, a declined hook, a non-fast-forward, a conflict) goes back to a cook with the
error, with no try counted; the same commit coming back keeps its count. Three failed attempts in a row on the same commit
park the ticket `parked` for the supervisor, never `parked:chef`, with the exact error in its comment (`Parked for the
supervisor: its delivery (commit <sha>) could not be published 3 times in a row.`) and one line in the kitchen's log; an
attempt that succeeds resets the count. The supervisor looks for the cause and unparks the ticket only once it is fixed;
unparked, the ticket publishes its kept delivery again, with no cook. The rules live in `runtime/src/repositories/kept-deliveries.ts`.

A round of sketches (`chef` projects only, spec 8.6) is kept the same way, as another kind of delivery: a cook's last line
`SKETCHES: <question>` counts when the question is the one of `sketches.json` and the checked files are the only change
(`design/captures.ts`; any other case is a counted send-back). While `kitchen.json` cannot be read, the cook's run waits
for it, unread, with no try and no delivery, and the kitchen's log says so once (#5107). The kitchen pushes the branch, opens no pull request, posts
`Parked for the chef: choose a direction. <question>` with the `brigade:design-sketches` marker, adds `parked:chef`, then
removes `taken`; after a failure or a restart it finishes only what is missing, and three failures in a row park the ticket
for the supervisor as above. An answer changes no `try:` label: `others` allows a new round, `choose` is read by the next
cook with the ticket's comments; a delivery that still has `sketches/`, or a further `SKETCHES:` after a choice, goes back to
a cook as a counted try. An answer for older images has no effect: the ticket waits for the chef again.

A cook's take and end go through its ticket repository (`runtime/src/repositories/ticket-cook.ts`), never through the kitchen's own git,
which runs in the clone only. At a take, the folder is made (from the commit the clone last fetched of the ticket, else
`origin/<branch>`, else the target) or reused, `origin/<target>` is set to the clone's, and the target is merged in by the sandboxed
runner (`launch/ticket-git.ts`: no network, a write only in the folder); a conflict is left to the cook. At its end, the same
runner commits what the cook left, counts the commits ahead of the base, and sets the ticket's branch at its head; the clone then
fetches that branch under `refs/brigade/tickets/<n>` (`repositories/ticket-fetch.ts`, its `upload-pack` run in the same enclosure,
`launch/ticket-sandbox.ts`). `repositories/kept-deliveries.ts` keeps and pushes that fetched commit from the clone: same branch, same
pull request, same checks. A repository git cannot read is never "nothing delivered": see below.
(#5385) At every take the folder also gets `origin/<integration branch>` (`main`) beside its target, as the clone has it then, written by the kitchen: a "merge main into epic/<n>" ticket, or a child whose base lacks a fix of `main`, can merge it. The folder still has no remote, so the cook can neither fetch nor push.
(#5611) A repository with no commit at all gets one at its first take: an empty commit on the base branch, made in the clone and pushed by the kitchen's git (`repositories/empty-repository.ts`), so the ticket grows from it and its pull request has a base; a repository with branches but none named as the base is never written to: the take fails, saying the base branch is wrong. `taken` is put only once the cook can start. A take that fails (its repository, its GitHub reads or its launch) says so on the ticket, `The take failed (try <n>/3): the kitchen could not <step>: <git's last line>`, counts a `try:<n>`, and leaves the ticket in Ready, whose card says `Take failed` and why; the third failure parks it for the supervisor (`Parked for the supervisor: its take failed 3 times. Last reason: …`, `supervision/take-failure.ts`). A git stopped at its time limit, a temporary GitHub error or a full station disk (`supervision/station-disk.ts`) counts nothing: the take is tried again at the next turn; a full disk is said to the chef first (see "The station's disk" below).
The supervisor's `chef` gesture (`{"chef": <n>, "question": "…"}`) is its only way to the chef: it writes `parked:chef` and the question, and takes `parked` off, which the chef sees in TODO (#5385, #5579).
The supervisor's `kitchen` gesture (`{"kitchen": {"title": "…", "body": "…"}}`, `ticket-store/github/kitchen-defect.ts`) files a defect of the kitchen itself as one `fire`, `prio:0`, `kitchen-defect` ticket on `benomite/brigade`; one cause has one open ticket: a defect whose title names the same cause (the words of a repeat, `again`, `a fourth time`, `(regression of #N)`, and ticket numbers set aside), or whose number the gesture names (`"defect": <n>`, among the `kitchen-defect` tickets only), gets a comment on the open ticket, or reopens the closed one with that comment, never a new ticket (#6277). The supervisor sees the filed defects (open and closed, each open one with the pull requests that close it) in its input, blocks what they block and unparks it once they are closed. It writes nothing of a private served project there. A defect only the chef can lift goes through `chef`, as a card in TODO (#5387).
The supervisor's `blocked` gesture (`{"blocked": <n>, "cause": "…", "who": "…", "gesture": "…", "defect": <n>, "fix": <n>}`, `runtime/src/kitchen/ask-chef.ts`) puts on the chef's TODO, in the pass where it sees it, a ticket the kitchen cannot unblock itself (a guard of the kitchen, a kitchen defect, a CI that gives no run): `parked:chef` instead of `parked`, and a card `Parked for the chef: the kitchen cannot unblock it: <cause>`, then `Who can act:`, `What to do:` and, with `defect`, the defect's issue on Brigade and its fix pull request. A chef's answer in words cannot lift such a cause: at the take, the kitchen starts no cook and puts the card back, `Parked for the chef: your answer cannot lift what blocks it, so no cook takes it again; …`. An answer that wrote files on the ticket's branch, or the supervisor's `unpark` once the cause is gone, lets a cook take it. The supervisor reads a blocked ticket's last word with the parked ones (#6059). A `parked:chef` ticket that asks the chef nothing (`asksTheChef`: its trusted comments hold no request to the chef with words, though it has some) is read there too, its line starting with `NO QUESTION`: the supervisor puts it back on the rail (`unpark`) or asks the real question (`chef`), in that pass, without the chef (#6433).
A step of the turn that fails the same way for an hour (the same error, its numbers aside; a success or another error starts the hour again) is a defect of the kitchen (`runtime/src/supervision/failing-steps.ts`): the next supervisor reads it, once, under « Les étapes de la cuisine qui échouent de la même façon depuis une heure », with its error and since when, and files it by its `kitchen` gesture; each failure is still logged as it comes (#6402). The steps are kept in `<state>/failing-steps.json`: a restarted kitchen neither starts their hour again nor tells one twice.
The supervisor judges a station that runs (`runtime/src/supervision/station-steady.ts`): in the quarter of an hour after the station comes back from a sleep or a lost network (`station.resumed()`, `runtime/src/supervision/station-pause.ts`), it is not launched (`the supervisor waits: …` in the log, once), and an answer that ends then is not applied (`the supervisor's answer is not applied: …`), so it files no defect and parks nothing for the chef. An agent's `chef`, `blocked` and `park` (without `after`) on a ticket that waits, its proof made or queued or an open ticket it depends on, are refused and logged as ignored (`kitchen/agents.ts`): a ticket that waits is not stuck (#6277).

No agent gets a GitHub token and a ticket repository has no remote: what an agent cannot read of GitHub, the kitchen reads with its own `gh` and writes in the prompt (`runtime/src/code-host/remote-state.ts`). The supervisor gets the open PRs, with when each last moved (`updated at`), and each `in-pass` ticket no pass runs for is marked so, with its PR's CI and conflict: it is not under review, and one green and unmoved for thirty minutes is a kitchen defect (#5423); a cook gets the PRs (open, merged or closed) whose head or base is its own branch, its base or its epic's branch, so it can tell whether its PR was merged without a `fetch` (#5390).

The kitchen's git runs outside the agents' sandbox, so it follows strict rules, all in `runtime/src/shared/worktree-git.ts` (#5078).
It runs in the clone and in the kitchen's own worktrees of it (for epics and for the base before a red CI), and never in a
ticket's folder, which an agent writes (#5222: a test follows a whole ticket cycle and checks it). No hook script and no file
watcher is started, and git never works inside a submodule. Every `git` call of the kitchen goes through this file.
The design review reads only the head the pass judged (`reviews.head`), then checks its captures and sketches
in the clone, at the head fetched from the ticket's repository (#5090).

**The pass's repository (`repositories/review-repo.ts`, #5219).** Each review gets a fresh repository `<worktrees>/review-<n>`, made with `repositories/ticket-repo.ts` at exactly the commit `origin/<branch>` names, never in the cook's folder, whatever it holds. It borrows the clone's objects. The pass runs there with `depot: "lecture"`: in the Linux enclosure (`launch/cloison.ts`) of the clone it sees only `.git/objects`, read-only, and its repository read-only; on macOS the launch has no writable folder. The commit judged is kept in `<folder>.commit`, since the kitchen's git never runs in the folder; both go when the review ends (`reviews.close`, #6145). The base folder the project's proofs are drawn in, `<worktrees>/base`, belongs to no ticket: it stays for the next delivery on that base and is made again when the base moves (#6259).

Every git command of the kitchen has a time limit (#5100): 2 minutes, and 10 for one that waits on the remote (`fetch`,
`push`, `pull`, `ls-remote`, `clone`). `BRIGADE_GIT_LIMIT_SECONDS` sets the first, for tests; the second stays five times
as long. At the limit, the command is stopped with every process it started (its process group, or its tree on Windows),
the locks it took are removed, and the error names the command: that project's turn fails, and the station's other
projects go on. A command stopped this way decides nothing: no try is counted, no publish attempt, no repair and no park;
a finished agent whose outcome it stopped is read again at the next turn. A read of what the base declares
(`.brigade/kitchen.json`, the network hosts) stopped this way fails the turn before anything is decided: the risk zones,
the release and the hosts are never taken as absent, so no PR merges without the chef.

Work that a cook left uncommitted and that cannot be committed goes back to a cook, with a try counted; it stays in the
worktree and is never left out of a delivery. A git error that keeps the kitchen from telling what a cook delivered
(looking for work left uncommitted, staging or checking it, counting the commits ahead of the base) is never read as
"nothing delivered" (#5102): the ticket is `parked` for the supervisor, never `parked:chef`, with no try counted and no
new cook, its branch and folder kept, and a comment giving git's error with its secrets masked
(`runtime/src/repositories/ticket-cook.ts`, `finish`). A cook that really delivered nothing is still sent back. A clone that keeps its references in `reftable` is not served: its turn stops
before anything else, and the log says why.

A review that cannot start does not keep its place at the pass. The kitchen tries it again 5 minutes later, with no try
lost, and the other tickets are reviewed in the meantime.

The cook's report replaces the description of the pull request at each delivery, and the pass judges only that
description. So a ticket sent back with its pull request still open is cooked with the previous report (#4920): its
cook gets the ticket, then `agents/kitchen/cook-again.md` and the current description in a fenced block, marked as
data to read, never a command. Those instructions ask for one complete report for the whole delivery, criterion by
criterion: keep the earlier proofs that are still true, redo those the correction makes out of date, say which ones were
kept, and never claim to have redone one that was not. A first delivery's cook gets `agents/kitchen/cook.md` and its
ticket only, as before. Only the ticket's own pull request is read (headed by `cook/<n>` in the project's
repository) and only when a writer of the repository or the kitchen's own account opened it; its secrets are masked
and its Brigade markers made inert, as in the report the kitchen writes. A description that is not given, or cannot be
read, is said in the kitchen's log, and the cook works as on a first delivery. A report that is empty or too short
(under 40 characters) still leaves the description as it is, and the ticket says so. The rules live in
`runtime/src/code-host/github/previous-report.ts`.

Every criterion has its test, but the cook breaks the code on purpose, and says so in its short report, only for code that
decides a merge, an approval or security, or that could lose work or data; elsewhere, only when its ticket asks (#5040). A
proof missing from the report is never enough for the pass to refuse: it first checks the criterion from the code, the tests
and the green CI, and refuses a real fault, a test that proves nothing, or an important criterion nobody can check, and that
serious code's missing proof when it cannot check it itself. The rules live in `agents/kitchen/cook.md` and
`agents/kitchen/pass.md`.

A served project's `CLAUDE.md` can address rules to the manager and to the pass (#6332). The manager applies them to each
ticket before its gesture, and rewrites a ticket such a rule refuses as it is in one gesture (`open` with `replaces` and a
`reason`): the kitchen opens the rewrite, and only then closes the ticket, the reason naming the rule and the new ticket's
number. A malformed or refused `open` leaves the ticket open. The pass refuses a delivery whose diff breaks one, and names the rule. A
project whose `CLAUDE.md` addresses them none is served as before; Brigade's own (`## Brigade's goal: generic`) makes every
ticket and change of Brigade hold for any project. The rules live in `agents/kitchen/manager.md` and `agents/kitchen/pass.md`.

The kitchen writes code that is its own documentation, on every project (#6449): no comments (a needed comment means a
missing name, type or split), never commented-out code, names that say what things do, a use similar to an existing one
reuses it, and dead or outdated code is deleted. The rule is one text, `agents/kitchen/self-documenting-code.md`, told as
it is to every cook and to the pass, in any project, language and code host. The pass sends back a delivery that adds a
comment, commented-out code, an unreached export or a second implementation of an existing use, naming the place; the
closing issue asks its cook to delete the outdated code it meets as well as the dead. A project whose written conventions
(its `CLAUDE.md`, its project sheet) say otherwise keeps them: the kitchen follows the project.

A served project needs a CI on its pull requests: the kitchen never merges a delivery with no test verdict. A pull request
with no check is neither reviewed nor merged and its ticket stays `in-pass`. The kitchen opens one `parked:chef` issue in
that project saying how to add one (a workflow on `pull_request` that plays the tests, `permissions: contents: read`, no
secret), and only when no CI can still be on its way (#4981):
- the ten minutes a CI has to start run from when the pull request's **current head** was pushed, not from when the pull
  request opened: an older pull request delivered again gets ten new minutes. GitHub's query gives no push time, and a
  commit's own date can be long before its push, so the kitchen counts from the first turn it saw that head, a time
  kept in `<state>/no-ci.json` across restarts;
- a pull request that conflicts is never read as "this project has no CI" (GitHub may start no check on it); when the
  conflict is gone, its head gets ten new minutes;
- a late head with no check opens nothing while a pull request of the project has had a check in the last 24 hours (also
  kept in `no-ci.json`): the kitchen logs it once per head, and does not ask the chef;
- one such issue at most is open: a project that really has no CI gets exactly one, restarts included.

An alert that is no longer true closes by itself: as soon as a pull request of the project has a check, the kitchen
closes its own alert with one line, `Closed by the kitchen: PR #<n> has a check, so this project has a CI and this
alert no longer holds.` It closes only an issue with that title opened by its own account, and never one with a comment.
All of it is read from the turn's one GraphQL query (each pull request's head, each issue's author and comment count,
the kitchen's own login): no new GitHub call at each turn. The rules live in `runtime/src/ci/no-ci.ts`.

**The kitchen's state files** (#6402; `runtime/src/shared/read-json.ts`). What the kitchen keeps across turns and restarts
(`no-ci.json`, `stuck-ci.json`, `ci-tries.json`, `proof-since.json`, `kept/<n>.json`, a run's `gestures.json`, and the
others under `<state>`, `disk-alert.json` beside them) is written aside, then renamed over the old file (`writeState`): a
full disk or a crash leaves the old file whole, never half of the new one. A state file it cannot read anyway (empty, cut,
not JSON) is set aside as `<file>.broken-<date>`, that state starts afresh, and the log says it in one line, once (`the
state file <folder>/<file> could not be read (<error>): set aside as <file>.broken-<date>, its state starts afresh`): no
watch fails on it every turn. A run whose `meta.json` cannot be read is said so too, and put away in `done/` with the
file set aside there.

**The station's disk** (#6145; `runtime/src/supervision/disk-watch.ts`). At each turn the kitchen reads the free space of the disk
that holds the project's clone. Below 10% free, it opens one `parked:chef` issue, `The station's disk is nearly full:
takes will fail`, for the whole station: in the project whose turn sees it first, which writes
`<BRIGADE_STATION_DIR>/kitchen/disk-alert.json` so no other project opens its own. The issue says the free space and
what takes it in the station's folders (`du -xhd 1` of `<BRIGADE_STATION_DIR>` and of the station's `/tmp`), and that
what is not listed lies outside them. From 15% free on, the kitchen closes it (`Closed by the kitchen: the station's
disk has <n> GB free again, of <m> GB.`) and forgets the file: the next shortage is said again. A take that fails on a
full disk says it too, if it was not said yet, even while the free space still reads above 10%.
The issue also lists what the package bounds by age with `systemd-tmpfiles` (`paquet/tmpfiles/brigade-station.conf`: Claude CLI logs 2 days, `brigade-proof-*` folders 1 day, where `proof-run.ts` creates them under `.brigade-worktrees/<project>/`, the station's `/tmp` 10 days) and so what still grows (#6280).
The kitchen also reads each `epic`'s split state (a `The kitchen's manager: split into` comment, `Split by the manager into` before #4878) and the `epic/<n>` branches of
the repository; a pull request headed `epic/<n>` belongs to epic `<n>` (#4697). The query reads only an issue's last five comments, so an
open issue whose `epic/<n>` branch exists is split, whatever its comments, and an epic whatever its labels: a lost `epic` label is put back
at the turn that reads it (`keepEpicLabels`, `runtime/src/epics/epics.ts`), and no agent removes it from a split epic, so its pull request is
always judged on its branch (#5423). With no uncalibrated ticket and a short rail, the manager is called on the top `epic` not yet split (never on a
split one, and only when its group of epics holds no place, below) and splits it whole: up to 30 children, opened `fire` at the epic's priority, and the branch `epic/<n>` created from
`main` before they open (#4700). The supervisor no longer splits epics; it may replace an epic's child by several tickets (a split of any other ticket is refused, on the ticket and in the log). The design is in
`docs/superpowers/specs/2026-11-27-epic-branches-design.md`, its plan in `docs/superpowers/plans/2026-11-27-epic-branches.md`.

A split never makes a second level of epic (#4967; `runtime/src/epics/split.ts`). A lone ticket, or an epic with no parent,
splits as above. A ticket that is already a child (`Epic: #<n>` in its body) is replaced instead: its tickets open `fire`
at its priority as children of `<n>` (`Epic: #<n>` then `Split from #<ticket>.` ending their bodies), so they are cooked
and merged on `epic/<n>`; no `epic/<ticket>` branch is created and the ticket is never labelled `epic`. Every open ticket
that depended on it then depends on all its replacements: a body that declares it gets `Depends on #a, #b: they replace
#<ticket>.`, and a ticket "blocked by" it on GitHub gets a "blocked by" link to each replacement. Then the ticket gets
`The kitchen's manager: split into #a, #b, children of #<n>: they replace this ticket, which closes.` and closes as not
planned, last: until then everything that waited for it still waits, and its epic always has an open child. Closed as not
planned, it never counts as work done, in the app's epic line or in the epic's pull request's list of children. A kitchen
stopped in the middle, or a GitHub call that fails (`SplitStopped`, #5136), keeps the manager's run and replays its answer at
its next turn, restarted or not, before deciding anything and without asking the manager again: the children already
opened (the latest issues of a trusted author ending on `Split from #<ticket>.`, which every child of a split carries, the
lone ticket's too; one GitHub created but answered with an error is found like the others), the dependencies and links already
there and the comment already posted are found again, never made twice. The parent's `epic` label and comment come only once
all its children exist; the replaced ticket's rewiring and closing likewise. A nested epic split before #4967 keeps its
`epic/<ticket>` branch: its children are merged on it and its own pull request goes to `main`, as before.

**One epic at a time, plus one `prio:0` epic** (#5020), per file zone (#6333, below). The kitchen takes new tickets from two epics at most: one
ordinary epic and one `prio:0` epic (the epic's own `prio:<n>`). An epic holds its group's place from its split until it
is closed or parked, even while its open children all wait or none is open (#5167): the place never moves before an epic
is finished. When several are open (as when this rule came in), the place goes first to the one whose final pull request
is open, so the tickets that fix that pull request start; then to one with a child already closed (one of the tickets its
split comment names is no longer open: it may be between two children); then to one whose work is under way (a child
taken, in pass, or with an open pull request); otherwise the first by priority, then by age. The others finish one at a
time, never closed or split again. A parked epic holds none (#3527, say), except one approved and waiting for the chef's
merge (`parked:chef` and `approved`): its pull request may conflict with the base, and the child that fixes it must not
wait for its own epic (#5082). An epic not yet split holds none: it waits for the place, never for itself. A free child of
another open epic is not taken, and the kitchen's log says once `#<n> is ready but waits for epic #<e>`, `<e>` being the
epic that holds the place (or its own epic, parked, when none does), unless a child of the epic that holds the place
waits for it (its `Depends on`, followed, and every child of an epic it names): two epics never wait for each other.
A nested epic split before #4967 is work of its parent: its children never wait for that parent.
Children already cooked or in pass finish, a child sent back with its pull request still open is cooked again, and a
ticket with no epic is not affected. While an epic of its group is unfinished, the manager cannot make another lone
ticket an epic (`runtime/src/epics/split.ts`): a split it answers for one whose split has not started (no `Split from #<n>.`
child yet) opens nothing; the ticket is labelled `epic`, not split, with the comment `The kitchen's manager: this ticket
must be split, but epic #<e> of its group is not finished: it waits as an epic, and is split once that epic is closed or
parked.` The rest of the same answer sees a lone ticket it split as an epic of its group, so a second one waits too. A
split already started finishes, and a child of an epic is still split inside its epic. The manager is called on an epic
not yet split only when its group holds no place, and then first, before the tickets to calibrate: a waiting one is not
asked again each turn. An epic whose only work left is its final pull request at the pass (`in-pass`, no open child)
keeps its place, yet no cook works on it: the manager is then called on the group's top epic not yet split, and splits it,
its children waiting for the epic at the pass; one epic is split ahead at most, and one sent back with a child is cooked
again and holds its place (#6327). **Epics that write other folders cook side by side** (#6333): an epic's
`Zones: scenes/world, shaders` line (its body) names the folders its tickets write (`.`, the whole repository); two
zones cross when one is the other or a folder inside it. The places go, in the order above, to each epic whose zones
cross none of those of the epics of its group already placed, and a child of another epic waits for the placed epic it
crosses. An epic with no `Zones:` line crosses every other, as before. The manager is called on an epic not yet split
once no cooked epic of its group crosses its zones; one with no `Zones:` line is called once beside cooked epics whose
zones are all known. Its `split` gives `zones`, from the file zones the project declares in its `CLAUDE.md`
(`agents/kitchen/manager.md`), and the kitchen appends them to the epic's body (`Zones: …`) when it has none; a split
without them that must wait is written `Zones: .`, so it is not called again before its place is free. Its prompt tells it to calibrate a ticket one cook can do rather than split it: an epic not
split that the manager calibrates loses its `epic` label (`runtime/src/kitchen/agents.ts`), and a cook takes it like any ticket. Same state, same places: a restarted kitchen gives them to
the same epics. The rule lives in `runtime/src/epics/epic-places.ts`, read by `decide.ts` and by the waiting log
(`runtime/src/kitchen/waiting-log.ts`). On its side, the manager keeps a bug one ticket, even with several criteria: it splits a
bug only if one cook cannot fix it alone, and says why (`agents/kitchen/manager.md`).

**An unusable answer from the manager** (#5137; `runtime/src/kitchen/manager-retries.ts`). When the manager's answer gives no
usable gesture for a ticket it was called on, the kitchen logs `#<n> asked of the manager once more — it gave no usable
gesture` and the ticket, still uncalibrated, goes to the manager again. If that answer is not usable either, the ticket
is parked `parked` for the supervisor, never `parked:chef`, with `Parked for the supervisor: the manager gave no usable
gesture for it, twice. Its last words: …`. The tickets asked once more are kept in `manager-retries.json` in the
project's state, so a restart between the two answers keeps the count; a ticket the manager answers starts again from
zero. The manager can still park a ticket for the chef with its own gesture.

**A pass that could run no command** (#5156; `runtime/src/kitchen/lost-shell.ts`). When a pass's stream shows a Bash command
refused with `task output swap refused` and no Bash command ran after it, the pass judged without its shell: its answer
is not used, even a `VERDICT: merge`. The ticket stays in the pass, no try is counted, and the kitchen logs `#<n> reviewed
again, no try counted — Claude Code refused every command of the pass (<k>/3)`. The third such review in a row parks the
ticket `parked` for the supervisor, never `parked:chef`, with `Parked for the supervisor: Claude Code refused every
command of the pass 3 reviews in a row …`. A command refused for another reason, or a refusal the shell came back from,
changes nothing; a pass that ran its commands starts the count again. The count is kept in `lost-shell.json` in the
project's state.

**A cook that could run no command** (#5563, #6132; `runtime/src/kitchen/lost-shell.ts`). The same refusal in a cook's stream:
nothing it says is used, and its cook starts again in place, no try counted, once its run is put away: on its folder as
it left it (commits and uncommitted files), on its own conversation (`--resume <session> --fork-session`, the
`session_id` of its stream), with `agents/kitchen/cook-resumed.md` as input; the ticket keeps `taken`. The first of a row
says it on the ticket, once (`Claude Code refused every command of its cook ("task output swap refused"): its cook
starts again in place …`); the kitchen logs `#<n> its cook starts again in place, no try counted — … (<k>/3)`. A stream
with no `session_id` leaves the ticket `taken` with no cook, so it is requeued (`its cook is gone`) and a new cook takes
it in the same folder. The third in a row parks the ticket `parked` for the supervisor.

A child (`Epic: #<n>` in its body) whose epic has an `epic/<n>` branch goes through the kitchen on that branch, not on
the base: its cook starts from `origin/epic/<n>`, its pull request is opened with `--base epic/<n>`, the base merged
into its worktree is `epic/<n>`, and a conflict with it goes back to a cook like a conflict with `main`. Once merged,
the kitchen closes it with `Merged into epic/<n>: ships with #<n>.` (GitHub's `Closes` acts only on the default
branch). A child's risk zones are not checked at its merge: they are judged at the epic's pull request. A child of an
epic with no branch (split before epic branches) and a lone ticket keep the base and its risk zones (#4699).

An epic with a branch, no open child, no open pull request from `epic/<n>` and a branch ahead of `main` gets `origin/main`
merged into it in a worktree; clean, the kitchen pushes it, opens the PR (`--head epic/<n>`, title `#<n> — <epic title>`,
body `Closes #<n>`, the epic's "Done when", the list of its children) and labels the epic `in-pass`; a conflict opens one
child, `Epic #<n>: merge main into epic/<n>` (`fire`, the epic's priority). An `in-pass` epic whose PR is red or conflicting
gets one such child too, and nothing else happens on that epic while a child is open: never a loop. `closeFinishedEpics`
closes only the epics with no branch (#4701).

An epic's final PR has the three-try limit of a ticket (#4908, `runtime/src/epics/epics.ts`, in `auto` too). A pass refusal, a red
CI (not a conflict), or missing or old captures adds one to the epic's own `try:<n>`, once for each PR head: the kitchen
writes `The kitchen: try <n>/3 of this epic's pull request, at <head>: <reason>` on the epic and reads it back, so a turn
read again or a restart counts nothing more. At the third the epic gets `parked` (for the supervisor) and no child opens.
The chef's send-backs and conflicts do not count, nor captures made old by the change one of them, or a pass refusal,
asked for once it is merged. No ticket takes an epic's captures any more (#5982): its final PR is asked of its judge with its change alone when it has no valid captures. Unparked with its final PR still open (neither `in-pass` nor `approved`), the epic goes back to the pass on
its own, its tries from zero (#5105, `backToThePass`): the kitchen writes `The kitchen: this epic is unparked with its pull
request open: …`, then puts `in-pass` and removes its `try:<n>`; a try comment written before it no longer counts, even for
the same head.

A red CI after the chef's `merge` answer, on a pull request with no design review, goes as on `main`, at no try (#5105,
`onChefAnswer`): nothing merges, a lone ticket loses `approved` and goes to a cook, and an epic goes back `in-pass` and gets
its child for the red CI; its comment `The kitchen: the CI of this epic's pull request is red at <head> after the chef
approved it: …` keeps that red from counting a try. With a design review, the pass judges it again, as before.

A red CI is first read against its base's (`main`, or `epic/<n>` for a child: the checks of its head). The failing tests are
the `✖ <name>` lines of the failed jobs' logs. If every failing test also fails on the base, the ticket loses no try and no
cook is sent: it stays `in-pass`, its comment says so and names the tests, and it waits for the base to be repaired. Once the
base's head is green, the kitchen merges it into the ticket's branch and pushes, so the CI runs again, with no try counted
(a conflict goes back to a cook as any conflict does). If at least one test fails only on the ticket, it goes back to a cook as
usual and the message names only those tests. When the base's result is missing, unfinished or unreadable (including a failed
base job whose log names no test), the kitchen guesses nothing: it waits at most 15 minutes, then sends the ticket back as
before. The waits are kept in `base-waits.json` in the project's state, so a restart does not reset the 15 minutes or repeat
the comment (#4924). The ticket that repairs that base never waits for it: the repair ticket of a red `epic/<n>`, or a
`repair-main` ticket on `main`, goes back to a cook with its failing tests and counts a try, then parks after the last as any
ticket; one already waiting when the station is updated goes back at its next turn (#5174).

The supervisor's facts about `main` carry, for each red run, its failing jobs and the last lines of their logs, masked (#5542; `mainFacts`): the kitchen holds the GitHub token, a cook and the supervisor do not, so a `repair-main` ticket copies them into its body.

A ticket's cost is kept on the ticket (#4046; `runtime/src/kitchen/run-cost.ts`): when a cook or a pass ends, the kitchen adds the tokens of
its stream (the `usage` of each `result`: input, output and cache writes, not cache reads) to the ticket's `spent:<n>` label (`spent:340k`,
`spent:1.2m`, two figures so the repository keeps few labels; the sum is a fair size, not a bill). The app reads it with the labels it
already has and shows it on the card. A write that fails is logged and costs nothing.

A cook's plan is kept on the ticket (#4052; `runtime/src/kitchen/cook-plan.ts`, format in `runtime/src/shared/cook-plan.ts`): its
instruction asks it to write, in its messages, a `PLAN:` line followed by one line per step (`- [x]` done, `- [>]` in progress,
`- [ ]` next) when it knows its steps and after each one. At each turn the kitchen reads the last such block of the cook's own
messages (not a subagent's, nor a tool's output) in its stream, at most eight steps of 100 characters, masked, and keeps it in
one comment of its own that starts with `The kitchen: its cook's plan`: posted the first time, edited only when the plan
changes, posted again if someone deleted it. The comment's id is kept in the run's folder (`plan.json`), so a restarted kitchen
edits the same one; a new run posts its own. A cook that writes no plan gets no comment. A write that fails is logged and tried
again at the next turn.

A red CI counts one try per commit (#5088; `runtime/src/ci/ci-tries.ts`). The commit a try was counted for is kept in
`ci-tries.json` in the project's state, so a restart keeps it. A cook that delivers that same commit again, unchanged,
costs no new try and goes to no new cook: its result is the old one, so the kitchen runs the commit's failed jobs again
once (`gh run rerun <run> --failed`) and says so on the ticket (`Delivered again with the same commit <sha>, …`). Green,
the pull request goes to the pass as usual. Red again (a turn that still reads the jobs it ran again waits for their new
attempt), or if they cannot run again, the ticket is parked `parked` for the supervisor, never `parked:chef`, with the
cause and the failed jobs in its comment (`Parked for the supervisor: commit <sha> was delivered again unchanged after
its CI failed, and …`); unparked and delivered once more unchanged, its jobs run again once more. A new commit counts its
own try, as before.

A cook sent back for a red CI gets every failed job's whole log, whatever the project's language, test tool or code host
(#6330; `runtime/src/ci/ci-logs.ts`): the kitchen never chooses lines by what they say. When it takes a ticket whose pull request
is red (or a child of an epic whose branch is red), it writes one file per failed job beside the cook's folder,
`<worktree>.ci/<job>.log`: the job's steps and conclusions first, then its whole log (on GitHub `gh run view --job <id> --log`,
each step under a `== <step> ==` line; on GitLab the job's trace, cleaned of colours and section markers), masked. The cook's
prompt names each file (`# La CI rouge de ton ticket`); its enclosure gives them read-only (the bwrap partition binds them, the
macOS sandbox grants `Read` on each), and only to a cook. A log over 4,000,000 characters keeps its start and its end, with a
line between them that says how many lines and characters were cut; the prompt states the limit. A job whose log cannot be read
is told by its failure annotations, whole, never by its warnings. The ticket's comment names the failed jobs and their steps, no
log line. The earlier try's files are removed at each take, and the folder goes with the ticket once it is closed. The repair
ticket of a red epic branch, and the supervisor's facts about `main`, carry each failed job's last lines (30 on GitHub, of the
failing step; 15 on GitLab), none chosen for what it says.

A red `epic/<n>` branch (#4923; `runtime/src/epics/epic-ci.ts`, its reads `runtime/src/code-host/github/ci.ts`): the kitchen reads the latest run of each workflow on the
branch's head commit (`tests.yml` also plays on a `push` to `epic/**`, so the branch has a full result). Once every run
is over and one is red, while `main` is green, the epic gets one child, `Epic #<n>: repair the red branch epic/<n>`, at
`prio:0`, naming the failing jobs and their failing tests; it is cooked on `epic/<n>`. The open child is the only memory:
no second one opens while it is open, restart or not. A red `main` keeps its own repair, and the epic waits for it.
**Chosen: `main` is merged into the red branch when `main` turns green**, rather than a second repair ticket for the same
failure: the fix already exists, so a cook would only redo it and conflict with it. The merge is pushed with no ticket; the
new head is judged on its own result, and a ticket opens only if it is still red (or if the merge conflicts: the ticket
then says to merge `main` too).

An open epic's branch keeps up with `main` (#4953; `runtime/src/epics/epic-sync.ts`). When `main` is green and has moved since the
kitchen last looked, and at most once an hour per epic, the kitchen merges `origin/main` into `epic/<n>` with a real merge
commit (`--no-ff`) and pushes it. The last look (its time and `main`'s commit) is `epic-sync.json` in the project's state, so a
restart keeps the hour; an epic with no entry (opened before this) is looked at once. An epic whose final pull request is open
(at the pass, or `parked:chef`/`human`) is not changed by a clean merge. A `parked` epic is left alone, conflict or not, and
no look is written for it, so the first update once it is unparked brings `main` in even if `main` has not moved (#5075). On a conflict nothing is pushed and the epic gets
exactly one child, `Epic #<n>: merge main into epic/<n>`, at `prio:0`, naming the files in conflict; no second one opens while
a child of that title (or, for an epic with a final pull request, any child) is open, restart or not. A ticket's branch is never
touched: it takes the epic's branch in at its next usual step (the merge `prepare` does), with no try counted. Extra GitHub
calls: none per epic; one `actions/runs` read of `main` (shared by every epic) each time an epic is due and `main` has a new
commit, so at most one per hour while `main` is green, and one per turn while `main`'s CI is still running. The git fetch and
push are not API calls.

An epic branch with no full run for its latest commit is never waited on forever (#4954; same file). A branch made before #4919
has the old `tests.yml`, with no `push` on `epic/**`, so it never gets a run. When the project has workflows on the branch
(`.github/workflows/*.yml`) and none names `epic/**`, and `actions/runs` has no run for the branch's head commit, the kitchen
notes the commit and when it first saw it (`epic-stale.json` in the project's state, so a restart keeps the 15 minutes). After 15
minutes, with `main` green, it brings `main` in exactly as above (merge commit pushed; on a conflict nothing is pushed and one
`prio:0` child opens), **whatever the once-an-hour limit says**. If the branch's new head (or, after a conflict, the same one) still
has no run 15 minutes later, the kitchen logs it once, for that branch and commit (`logged` in the same file), not on every turn. A
project with no workflow, a workflow with `epic/**`, a commit that has a run, or an epic with a final pull request behaves as before.
Extra GitHub calls: one `actions/runs?per_page=1` read per epic per turn, only while its workflows lack `epic/**` and its head has
no run yet (none for a project without workflows or a current workflow); the `main` read is the one above. Git reads are not calls.

An `in-pass` epic with no open child and a finished CI gets a pass on its PR, which judges the whole diff against the epic's
"Done when" and writes `## What changes for the user`; the kitchen puts that section in the PR's body (a later pass
replaces it). Approved, the PR is merged and `Closes #<n>` closes the epic, unless it touches the paths of a review judged by the chef, or the
project has a review with `"epic": true` judged by the chef in `.brigade/kitchen.json`: the epic then gets `parked:chef` +
`approved` and is merged on the chef's `merge` answer, as a risk-zone PR is. Refused (or red, or no verdict), the PR gets one
child carrying the reason and the epic stays `in-pass` (#4702); the epic records the refusal, the red CI or the conflict in a
comment (`The kitchen: <reason>. Child #<c> is opened for it.`). An epic whose chef answers its request with anything but an
approval gets one child, `Epic #<n>: the chef's answer on PR #<pr>`, carrying the chef's exact words, and goes back
`in-pass`; a child of that title already open (a restart) is not opened again.

### The chef's approval

A pull request the pass approves that a review judged by a human holds (a risk zone, the screens, an epic's release) is merged only on
its judge's approval of that very change (#4878, #5982): the chef, or the human the review names. The rules live in `runtime/src/design/chef-approval.ts`, itself a risk zone of
this repository's `.brigade/kitchen.json`. So is `.github/`: its workflows use the publication secrets and write to the
repository's actions and issues (#5200). Adding, changing, moving or deleting a file there waits for the chef's merge, with
the file named in the request; a delivery that does not touch it is merged as before.

- **The request.** One kind, whatever the review (#5982). The kitchen posts `The pass approves PR #<pr>, but <why>: it waits for <judge>.`, then,
  on its own last line, `<!-- brigade:review-request judge=<login or chef> pr=<pr> head=<commit> images=<hash or none> change=<hash> -->`
  (`images` is the hash of the captures it shows, `none` when its proof is the change alone), then labels the ticket
  `parked:chef` + `approved`. `head` is the commit the pass judged (#5198); a request standing for another commit is posted
  again. `change` is `git patch-id --verbatim` of the pull request's own diff from its merge base with the base
  branch (renames not followed, binary content included): over the files the rule covers, the risk zones (and the paths of
  the reviews that show screens, when no screen could be shown), or the whole pull request when the release is the chef's.
  A version after the one shown keeps the request when the shown head merged with the base gives this head's covered
  files: a conflict in a file no rule covers asks nothing again (#6372). A request asked again names, after `Changed since
  the version last shown:`, the covered files that changed, and only those. The request comes before the labels: a kitchen stopped between the two finds its request
  standing at its next turn and only puts the labels, without asking the chef twice.
- **The judge's answer.** Only the judge's own comment counts: the chef's is any trusted author's, a named human's is that
  login's alone; someone else's `merge` lifts nothing (the ticket is parked again). A request that shows images is answered by the design view's
  answer markers only. The old forms of the request (`brigade:merge-request`, `brigade:design-review`) are still read, as the chef's. An approval is an answer whose marker says `gesture=merge`, or a comment whose whole text is
  `merge` (any case, a final full stop allowed), once the known `<!-- brigade:reponse … -->` line is removed. Any other
  text is a request. An answer counts only for the latest request posted before it and only for the pull request it
  names; the latest answer wins. The kitchen's own comments are never answers: every comment of an agent's gesture starts
  with `The kitchen's <role>: `, and every text the kitchen posts has its Brigade markers made inert (`&lt;!--`), but for
  its request's marker. A marker counts only at the very start of an answer, or on the request's last line.
- **The merge.** Just before merging, the kitchen fetches, computes the fingerprint again on the exact head it merges and
  names that head (`gh pr merge --match-head-commit`), so GitHub refuses it if the branch moved. A different fingerprint
  (a change in a risk file, a file added to a risk zone) merges nothing: the ticket goes back `in-pass`, the pass judges
  the new version, then the chef is asked again. The approval merges only the commit the pass judged, as a design
  review's does (#5198): a branch that moved since, a clean update from the base included, goes back `in-pass` too, and the
  pass judges the new commit; approved with the same fingerprint, it is merged with no new request, since a clean update
  from the base keeps the pull request's own diff. A request that names no commit (posted before #5198) is judged once more
  by the pass the same way. A request with no fingerprint (posted before #4878) is asked once more.
- **What cancels it.** A refusal by the pass (`… refused by the pass: <reason>`, the last one before parking for the
  supervisor included, and on an epic its record) cancels every earlier approval. A red CI or a conflict cancels none: the
  fingerprint decides.
- **What agents cannot do.** No agent gesture adds or removes `approved`, nor unparks or closes a ticket that has
  `approved` and `parked:chef`, nor removes its `parked:chef`. On the chef's answer (the app removes `parked:chef`), the
  kitchen merges, sends the ticket back to a cook with the chef's words, or, on an epic, opens the child above.
- **A temporary GitHub error is retried, never parked for the chef.** When GitHub answers a gesture (calibrate, split, park,
  close, comment) with a temporary error (`runtime/src/kitchen/host-temporary.ts`), the gesture did not happen and the ticket
  goes back to its agent at a later turn; no `try:` is counted. After 3 such errors in a row on one ticket it is `parked`
  (for the supervisor) with a comment that names the GitHub error.
- **A refused label change is said.** No agent sets or removes `in-pass`, `taken`, `approved`, `accepted` or a `try:N`
  (and `parked:chef` as above); the supervisor's and the manager's prompts list them. A `labels` gesture asking for one
  still makes its other changes, and logs `<role>: #N label change refused, the kitchen keeps <labels>`, never an empty
  `labels + -`. That agent's `comment` gestures on the same ticket in the same answer are not posted
  (`<role>: #N comment not posted, its label change was refused`), so no comment says the change was made (#5175).
- **A cook's or the pass's answer survives a temporary GitHub error (#5154).** While the kitchen applies a finished cook's or
  pass's answer (a send-back, a park, a dependency, a proof, a delivery, a merge, a closing), each gesture that lands is
  written in the run's `gestures.json`. A temporary error keeps the run: at the next turn, restarted or not, the answer is
  applied again and every gesture already written is skipped, so no comment, try, pull request or merge is made twice; a
  comment, closing or merge GitHub did before answering with the error is found on GitHub, not done again. A ticket sent
  back gets its reason posted **before** its labels and its try change. After 3 such turns in a row, the ticket is
  `parked` for the supervisor (never `parked:chef`, no `try:` counted), with a comment that names the error; the answer
  stays kept, holds its ticket but no cook's place, and is applied again once the ticket is unparked. The rules live in
  `runtime/src/kitchen/kept-answers.ts`.
- **A closing is checked.** Every ticket the kitchen closes (supervisor, an accepted `DONE:` proof, an epic, a child
  merged into its epic) is closed first, then its state is read back from GitHub; only a ticket read `closed` gets its
  comment (`Closed: <reason>`). A closing refused, failed, or answered while the ticket stays open posts once
  `The kitchen could not close this ticket: <reason>` (a retry that fails the same way posts nothing new) and is never
  logged as closed (`runtime/src/ticket-store/checked-close.ts`, #4941).

## The closer

Once a project has `MERGES_PER_PASS` = 20 merges on its base since its last closing issue, none is open and none was opened in the last 24 hours, the kitchen opens one closing issue (`runtime/src/closing/closer.ts`, at the end of each turn and at most every ten minutes, on every project the station serves). The issue is an ordinary ticket (label `fire`, `model:` and `effort:` from `closer.calibration`): the manager, a cook and the pass take it like any other. Its body (mark `<!-- brigade:fermeture sha=… -->`, title `Closing pass on \`<base>\`: …`) gives the drift (lines added against removed over the last 20, 50 and 100 merges), the ticket times and first-try rate, the candidates (dead exports, duplicated passages, from `runtime/src/closing/`) with their files, what to do with the outdated code met in those files (deleted, as the kitchen's way of coding says), and the criteria: its diff removes more lines than it adds, and no more than `closer.maxRemovedLines` (500 by default) lines.

The previous closing issue is read back from GitHub by the mark in its body or by its title (the rule of `isClosing` in `app/src/team-of-the-box.ts`; only trusted authors count), so a restart or a second station opens no duplicate; two stations that open one together keep the oldest. The settings are those of `.claude/brigade/projet.json` on the base ([`reglages.md`](../reglages.md)).

When it opens none, the kitchen logs the reason in one line when it changes and the station publishes it in `closers` of its `en-service` file, project by project: no calibration, a closing issue still open, the last one under 24 hours ago, fewer than 20 merges since the last (counted), or no duplicate nor dead code to propose.

## One station per project

Only one station at a time should work on a project. Its **lock** is a git reference in the project's repository on
GitHub, `refs/brigade/station`, never a branch or a tag. It points to a commit that holds only its holder: a station's
random ID (`lock/station-id.ts`) or `stopped`. That commit is the same on every machine (`markOf`, computed with no git
and no network): an empty tree, `brigade <brigade@localhost>` at `1000000000 +0000`, and the message
`brigade station <holder>`. A repository that uses SHA-256 is not supported: its lock is unknown.

- **Read:** `git ls-remote origin` only, no GitHub API call. Only the lock on GitHub counts, never a local reference. A
  lock that cannot be read (no network, an answer that cannot be read) is an error, never a free lock.
- **Moved:** `git push --force-with-lease=refs/brigade/station:<the commit read, or empty if it has never existed>`. Of
  two stations that take a free lock at once, exactly one gets it; a station with an old view changes nothing. A refused
  push reads the lock again: if it changed, nothing more is done; if not, it is an error. The lock is **never deleted**:
  an empty or invalid holder or reading is refused before any push.
- **Taken:** before each project's turn, the kitchen reads its lock (`projectLock`). It takes it only if it has never
  existed; after that, only its holder or the user moves it. A problem with the station's ID makes the lock `unknown`,
  and no lock moves.
- **Reported:** in the station's log, only when it changes — `the lock is held by this station`, `the lock is held by
  another station; this station still cooks (not enforced yet)`, `the lock says the project is stopped; …` or
  `the lock is unknown: <reason>; …` — and in `en-service`, as `"locks": {"<project>": "held" | "elsewhere" |
  "stopped" | "unknown"}`, without the reason, which stays in the log. A reader older than this field ignores it.

**Nothing is enforced yet** (part A of [`2026-12-01-one-station-lock.md`](../superpowers/plans/2026-12-01-one-station-lock.md)):
every project's turn runs as before, whatever its lock says — held by another station, refused by the repository's
rules, or unknown. Part B will make a station that does not hold the lock act on nothing for that project.

## Replaying a proof on the station

When a review's proof fails on a box and nowhere else, replay it there as the pass makes it (#6274): one command, on the station that
serves the project, for the base and for the delivery.

```bash
sudo /usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/commands/proof-replay.ts <project> <ticket> [<branch>]
```

`<project>` is the project's name in `/var/lib/brigade/kitchen/projects`, `<ticket>` the ticket whose delivery is replayed (its branch
`cook/<ticket>`, or the `<branch>` given, `epic/<n>` for an epic). Run as root, it runs itself again under `systemd-run` with
what `systemctl cat brigade-station.service` gives the service (its user, environment, network rules, `/tmp` and folders), so it draws
in the very conditions of the pass; run as any other user it runs as it is, on the station `BRIGADE_STATION_DIR` names (a cook of
Brigade replays a proof on a station of its own this way, as `runtime/test/design/proof-replay.test.ts` does). It takes the tool of
the review that covers the delivery's files from the base (`.brigade/kitchen.json`, `.brigade/tools.json`), draws the base and the
delivery with the station's own proof chain (`launch/proof-run.ts`: the enclosure, the project's gate, the base's
`worktree-setup.sh`, which alone prepares the folder) in folders of its own, `<worktrees>/replay/`, never the pass's,
removed after, and prints one line a side:

```
The proof of cook/42 on main, replayed on this station as the pass makes it:
- base 1a2b3c4d5e6f: 110 screens
- delivery 9f8e7d6c5b4a: failed at its setup step: preparing the folder failed: the project's worktree setup exited with 1 [...]: ...
```

A side says its number of screens (and `no display` with the tool's reason, when it wrote `no-display.txt`), or the step it broke at
(`setup`, `dependencies`, `modules`, `display`, `fonts`, `output` for what it wrote, `tool`) and what was said. It exits 0 when both
sides drew, 1 when one did not or no review of the delivery names a declared tool, 2 when it was called wrong. It runs beside the
kitchen's proofs, never in their queue: on a loaded box both take longer. It is no part of the kitchen (nothing in `runtime/src` runs
it), so it lives in `runtime/commands/`, which the station package carries beside `src/`.

## Where it runs

| Station | What starts the kitchen |
|---|---|
| A Linux server (the box) | The Debian package `brigade-station` ([`runtime/paquet/`](../../runtime/paquet/README.md)): `brigade-station.service` runs `src/kitchen/main.ts` with `BRIGADE_STATION_DIR=/var/lib/brigade`, agents in `bwrap`, the unit reaching only localhost; `brigade-station-porte.service` holds the gates, its only way out. Installed by `installer-station.sh` ([`docs/installation-station.md`](../installation-station.md)) |
| A Mac | The app, which runs it as this computer's station (`PRINCIPAL`, `app/src/workstation/role.ts`), or the launchd agent `installer-station.sh` writes. Agents run in Claude Code's sandbox: [`mac-new-kitchen.md`](mac-new-kitchen.md) |
| Windows | `installer-station.ps1` starts it. No sandbox is available there: the kitchen launches no agent, and says why in the station's log |

Once started, the kitchen writes `<BRIGADE_STATION_DIR>/en-service` (its version, its pid, since when, the projects
it serves, and each one's lock) and rewrites it when that changes: the station's update keeps a new version only when the kitchen says it
is in service on it, and the app reads it too. Stopping the kitchen stops no agent: each one finishes under its relay,
and the next kitchen takes it back (`KillMode=process`).

The kitchen also publishes what the station is in its gist's `brigade-station.json`: its name, machine, version, projects and, as `moteur` (`id`, `fallback`, `until`), the engine in service (`engine` of `en-service`). A station with no gist creates a secret one on its first turn and shows its pairing code in its log (`tape ce code dans l'app`); what it keeps (gist, code, pairing) is `<BRIGADE_STATION_DIR>/appairage.json`, and a gist gone from GitHub makes it create another. It writes on a change and every 285 s, looked at each turn (`account/github/publication.ts`, tests: `test/account/publication.test.ts`, including `kitchen/main.ts` started against a fake `gh`): that is what another computer's card shows.

The box's update: every ten minutes `brigade-station-mise-a-jour.timer` installs the latest `station-<version>`
release; if the kitchen does not say it is in service on it within two minutes, or serves fewer projects than before,
the previous package comes back. `gel=oui` in `/var/lib/brigade/reglages` freezes the version.

## Variables

| Variable | Default | What it sets |
|---|---|---|
| `BRIGADE_STATION_DIR` | required | The station's folder: `kitchen/projects`, `kitchen/station-id.json`, each project's state, `en-service` |
| `BRIGADE_KITCHEN_TURN_SECONDS` | `60` | Time between two turns |
| `BRIGADE_GIT_LIMIT_SECONDS` | `120` | Time limit of a git command of the kitchen; one that waits on the remote gets five times as long (#5100) |
| `BRIGADE_GH_LIMIT_SECONDS` | `120` | Time limit of a `gh` call of the kitchen; one that never answers is stopped and fails as a temporary error, so it never freezes the turn (#5977) |
| `BRIGADE_CLAUDE_BIN` | `claude` | The `claude` the agents run (the tests give a fake one) |
| `BRIGADE_GH_BIN` | `gh` | The `gh` the kitchen runs |
| `BRIGADE_STATION_PROVIDES` | none | The capabilities this station provides (`godot, macos`). A ticket's `Tools: a, b` line names project tools (`.brigade/tools.json`): a station lacking a tool's capability, or a value for its secret name (in `BRIGADE_SECRETS_FILE`, checked by name, never read out), does not take the ticket and says once on it what is missing and where (`tools/ticket-tools.ts`) |
| `BRIGADE_STATION_PORTES` | none | The gates' ports file: the kitchen and each project go out through their gate |
| `BRIGADE_SANDBOX_BIN`, `BRIGADE_SANDBOX_HIDDEN` | none | `bwrap`, and the folders it hides from agents (Linux) |
| `GH_TOKEN`, `GITHUB_TOKEN` | none | The kitchen's own GitHub token; never given to an agent |
| `GITLAB_TOKEN` | none | The kitchen's own gitlab.com token (the app gives the station the one of the chef's `glab`); never given to an agent |

## On the dev workstation

```bash
eval "$(.claude/brigade/worktree-setup.sh <n> "$PWD")"
mkdir -p "$BRIGADE_STATE_DIR/kitchen"
echo "brigade benomite/brigade main CLONE=<a clone reserved for this trial>" > "$BRIGADE_STATE_DIR/kitchen/projects"
BRIGADE_STATION_DIR="$BRIGADE_STATE_DIR" npm --prefix runtime start   # Ctrl-C to stop it
```

**Started this way, it is a real kitchen.** It reads the repository's real issues with your `gh`; a ticket carrying
`fire` launches a real cook on your Max quota, with no permission prompt, which pushes its branch and opens a pull
request; the pass judges it and merges what it approves. The tests drive a fake `claude` (`BRIGADE_CLAUDE_BIN`) and a
fake `gh` (`BRIGADE_GH_BIN`), and use no quota.

## Rules of this repo

They hold for the runtime, and for the app's tests where they name tests. The gates (`.claude/brigade/gates.sh`)
check some of them, and their `FAIL` line names the rule; they judge only the files the change touches.

- **What the gates play.** The runtime tests, then the app's, and the type check if declared. A change to a zone's
  code runs the type checks of both zones. `BRIGADE_GATES_TESTS=proches` plays only the tests close to the change
  (dev workstation, while working), and `BRIGADE_GATES_TOUT=1` plays everything. No network, no real `claude`, no
  screen.
- **New runtime code is reached from where the station starts**: every new export under `runtime/src` has a caller
  chain up to `kitchen/main.ts` (`openKitchen`) or one of the entry points above, and a test that goes through it. An
  export only its tests call is a blocking review finding.
- **A test never races the clock**: several suites run at once and each takes three to four times as long. It waits
  for a fact (`jusqua`, a file written, a dead process).
- **The 2 s rule**: a test or a guard over 2 s fails, unless it is listed in `runtime/test/garde-duree/exceptions.ts`.
  While working, after writing or raising a guard (`jusqua(…, <ms>)`, a literal `timeout`, `delai`, `plafond` or
  `garde`), play `cd runtime && node --test test/garde-duree/garde-duree.test.ts`.
- **The tests that guard a whole folder are never close to a diff** (`architecture.test.ts`, `sans-invite.test.ts`,
  `garde-duree/garde-duree.test.ts`): a change that adds a module under `runtime/src`, an import of
  `node:child_process` or a network call plays them by hand.
- **A test's `git` runs under `ENV_GIT`** (`runtime/test/outils.ts`), and so does every child it launches that runs
  `git`: `env: { ...ENV_GIT, … }`, never `process.env`. The CI runner gives `git` no identity.
- **No process launched by a station asks a question.** Every process the runtime launches goes through
  `runtime/src/shared/sans-invite.ts` (`GIT_TERMINAL_PROMPT=0`, a failing askpass, `GH_PROMPT_DISABLED=1`, `ssh -o
  BatchMode=yes`). A module that imports `node:child_process` directly fails `test/sans-invite.test.ts`.
- **A rule the kitchen must keep in every state is judged by the simulation** (`runtime/test/simulation/rules.ts`, [`simulation.md`](simulation.md)),
  not only by the test of the ticket that taught it. A change that fixes a failure the simulation found removes its
  `finding` line from `replays.ts`.
- **Cooks do not write `CHANGELOG.md`**: the changelog is the release notes `publier-app` writes from the merged PR (an epic's "What changes for the user", a lone ticket's title); an epic's release raises the app's minor version, a lone ticket's the patch. Design: [`2026-11-27-epic-branches-design.md`](../superpowers/specs/2026-11-27-epic-branches-design.md), plan: [`2026-11-27-epic-branches.md`](../superpowers/plans/2026-11-27-epic-branches.md).
- **A conflict with the base is resolved by the ticket's cook**, in its own branch: it merges the base, resolves the
  conflicts and commits the merge. A conflict is never handed to a new ticket.
