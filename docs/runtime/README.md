# The runtime: the kitchen

The runtime is one program, the **kitchen** (`runtime/src/kitchen/main.ts`). One loop serves every project of a
station: at each turn it reads GitHub, decides, and launches agents — cook, pass, manager, supervisor — whose
instructions are prompts (`agents/kitchen/`). It lives in `runtime/`, runs on Node 26 with no build and no run-time
dependency.

**This page says where each part lives and why; the code and its tests say what it does.** A service's tests are the
files of `runtime/test` that import it (`git grep -l "src/<service>/" runtime/test`): their names say the rules, and the
commits that name a ticket say why.

| Page | What it holds |
|---|---|
| [`mac-new-kitchen.md`](mac-new-kitchen.md) | The kitchen on a Mac: declaring a project, what Claude Code's sandbox needs, what happens without it |
| [`bac-a-sable.md`](bac-a-sable.md) | What an agent may do on the network, on Linux (`bwrap`) and on macOS (Claude Code's sandbox) |
| [`isolation-and-network-filter.md`](isolation-and-network-filter.md) | The rule: isolation and the network filter on every station, and the lethal trifecta reason |
| [`adversarial-tests.md`](adversarial-tests.md) | Each hostile ticket repository case and the test that covers it, for the security review |
| [`simulation.md`](simulation.md) | The kitchen against thousands of random sequences of events: the worlds, the rules it must always keep, the faults put back as proof, how to search |
| [`../design-review-flow.md`](../design-review-flow.md) | The reviews a human judges, as a table of states and events, drawn from the test that plays it on the real code |
| [`../seams.md`](../seams.md) | The seams to the code host, the ticket store and the engine, and what a provider must give |

The designs and their reasons: [`2026-11-26-agents-in-prompts.md`](../superpowers/specs/2026-11-26-agents-in-prompts.md)
(the kitchen and its prompts), [`2026-11-27-epic-branches-design.md`](../superpowers/specs/2026-11-27-epic-branches-design.md)
and its plan [`2026-11-27-epic-branches.md`](../superpowers/plans/2026-11-27-epic-branches.md) (epics),
[`2026-11-29-app-design-and-review-design.md`](../superpowers/specs/2026-11-29-app-design-and-review-design.md) and its plan
[`2026-11-29-app-design-and-review.md`](../superpowers/plans/2026-11-29-app-design-and-review.md) (the design review),
[`2026-12-02-ticket-repos-design.md`](../superpowers/specs/2026-12-02-ticket-repos-design.md) (a repository per ticket),
[`2026-12-01-one-station-lock.md`](../superpowers/plans/2026-12-01-one-station-lock.md) (one station per project).

## The services

`runtime/src` is one folder per service, and nothing loose at its root. Each service has one interface,
`<service>/index.ts`: what it offers, said by the names and types of its exports alone, with no comment; its other files
are internal.
**Read an entry point and the interfaces it names first** (`kitchen/main.ts` for the kitchen, the table of entry
points below for the other programs): an entry point imports interfaces only, so that reading tells how the program
works. Open a service's internal files only when your ticket touches that service.

| Service | What it holds |
|---|---|
| `kitchen/` | The loop: `main.ts` (the entry point), a project's turn (`kitchen.ts`), the policy (`decide.ts`, one pure function), the agents' prompts, runs and answers |
| `supervision/` | What the kitchen watches of itself and of its station and tells once: a failed or stuck take, a step that keeps failing, a full disk, a sleep or a lost network, an update that came back |
| `epics/` | Epics and the manager's split: an epic's branch, its children, its CI, its final pull request |
| `ci/` | A delivery's and the base's CI: the logs a cook gets, the tries, a red read against the base's, a CI missing or stuck, a red base rerun |
| `repositories/` | A ticket's own repository, from its take to its delivery and its sweep, and the pass's repository |
| `scenarios/` | The hidden scenarios of a ticket: when its writer starts, its answer written to the state folder, the pass held while it runs, the file removed when the ticket closes |
| `design/` | The review a human judges and the pass's proof: the chef's approval, the proof tool's run, `.brigade/kitchen.json` on the base |
| `ticket-store/`, `code-host/` | The two services the kitchen runs on, and the only places that call GitHub or GitLab: their providers are folders of their own (`github/`, `gitlab/`); see [`../seams.md`](../seams.md) |
| `engine/` | What runs an agent: Claude (its subscription or an API key) and Codex, each in a folder of its own; see [`../seams.md`](../seams.md) |
| `project-engines/` | The engines a project allows (`.brigade/kitchen.json`), and the reason its agents wait when none can start |
| `launch/` | How the kitchen launches an agent, a proof tool or a ticket's git in the agents' enclosure (`partition.ts`) |
| `sandbox/` | The agents' enclosure: what an agent may do and reach, and the hooks that let a cook run its checks |
| `worktree-setup/` | A cook's start after its project's worktree setup, run in the cook's own enclosure: the tools it installs and the `export` lines it prints, in every command of the cook |
| `station/` | The station's network gates, the only way out (`hold-doors.ts`), and the allowlist the kitchen publishes for them |
| `relay/` | The relay that carries each agent so it outlives the kitchen (`relay.ts`), and the masks of secrets and credentials |
| `tools/` | The project's tools a cook calls by name (`tools/ask.ts`), and whether a station can run a ticket's tools |
| `closing/` | The closer, the kitchen's periodic closing pass, and what it spots: dead exports and duplicates |
| `lock/` | One station per project: the station's ID and a project's lock |
| `update/` | The station's update (`main.ts`), and the kitchen saying it is in service |
| `max-connection/` | The installer's Max connection of the station's account (`connect-cli.ts`) |
| `account/` | What a station publishes of itself on its account |
| `wanted/` | The projects the app asks of the station in its gist: cloned, their line added, or refused with the reason it publishes; and the missing clone of a line that names none |
| `terminal/` | The station's encrypted terminal for the phone: its certificate, the WebSocket at `/second/<project>`, the check of the caller's GitHub account, and the `terminal.json` the station publishes |
| `stations/` | The stations a project allows (`.brigade/kitchen.json`), and the reason an agent of it does not start on another |
| `main-runner-wait/` | A main-branch run that ended without any job starting is an infrastructure wait, not a red main: no repair ticket, the run goes again with a growing delay |
| `runner-wait/` | A PR job that never started because no runner was acquired: no try counted, no cook sent, its jobs run again with a growing delay |
| `review-rounds/` | What the pass's verdict leads to: a refusal sends the delivery back to a cook, except at its last try, when its pass says it reopens no leg of the lethal trifecta: it goes on to its merge on green gates and CI, the pass's remarks kept on its ticket |
| `project-turn/` | One project's turn on a station: its lock and base checked, the kitchen turned, and a project refused after two identical failures in a row |
| `shared/` | What every service uses and the app reads alike: launching with no prompt (`no-prompt.ts`), the kitchen's git, state files, projects, labels, trust, the design review's files |

`runtime/test/services/services.test.ts` fails, naming the file, when a file sits loose at the root, a service has no
interface, an interface holds code, a service imports another service's internal file, an entry point imports anything
but interfaces, a file holds a comment, or an export is reached by no code (an interface's name by no other service and
no entry point). A service that a small program loads (the gates, the update, the hooks) never imports the kitchen's
services: its program would load the whole kitchen.

Each service stays under a ceiling of code lines of its own, and so does what a cook reads first, the entry points and
the interfaces (`CEILINGS` and `FIRST_READ_LIMIT` of `runtime/test/kitchen/taille-du-code-atteint.test.ts`). A delivery
never raises a ceiling: over it, the test names the service, by how many lines, and its biggest files, and the delivery
deletes code in that service (dead code, duplicates, special cases). A new service gets its ceiling in the same table, at
its size plus a small margin. A code line is counted after automatic formatting, without comments or blank lines
(`runtime/test/kitchen/code-lines.ts`, #5821). A provider adapter, a folder `<service>/<provider>/` of `ticket-store/`,
`code-host/`, `engine/` or `account/`, is outside its service's count and has a ceiling of its own, 2,400 lines of code
per provider and per service. A pull request that changes a file a size test counts (`// gates: compte <path>` in its
header) plays it on the result of merging it into its base: the `taille` job of `tests.yml` runs
`.claude/brigade/taille-de-la-fusion.sh` (#4952).

`runtime/src` holds only what the kitchen imports, directly or not, and the programs launched beside it:
`runtime/test/kitchen/fermeture-des-imports.test.ts` fails on a file that `kitchen/main.ts`, the providers' registries
(`code-host/registry.ts`, `engine/engines.ts`), an `ExecStart` of `runtime/paquet/systemd/` or the installer's Max
connection does not reach.

| Entry point | Launched by |
|---|---|
| `relay/relay.ts` | the kitchen, for each agent |
| `engine/` | the kitchen, for every agent it starts (`launch/kitchen-launch.ts`), the answers it reads (`kitchen/runs.ts`) and the quota it counts (`kitchen/run-cost.ts`): the engine seam, Claude's adapter in `engine/claude/`; see `docs/seams.md` |
| `station/hold-doors.ts` | `brigade-station-porte.service`: the station's network gates |
| `update/main.ts` | `brigade-station-mise-a-jour.timer`: the station's update |
| `max-connection/connect-cli.ts` | `installer-station.sh`, under Linux: the Max connection of the station's account |
| `sandbox/bash-hook.ts`, `sandbox/brigade-hook.ts` | the agent's hooks, through its settings |
| `worktree-setup/start.ts` | the kitchen, as the command of a cook whose worktree has a setup: the setup, then the agent with its exports |

## Declaring a project

One line per project in `<BRIGADE_STATION_DIR>/kitchen/projects`, read again at every turn — no restart:

```
<name> <owner/repo> <base> [PLACES=<n>] [CLONE=<path>] [TICKETS=<project>]
```

- The app's `Who cooks <project>?` writes the line itself: choosing a station puts the project in that station's gist
  (`brigade-wanted.json`: name, repository, code host, tickets' repository, the instant asked), which the station reads at each
  turn under its ETag (`account/github/own-gist-file.ts`). It clones the repository from its code host into
  `<BRIGADE_STATION_DIR>/<name>/depot` (beside it first, so a failed clone leaves nothing), takes its default branch as the base,
  and adds the line; a request it took is never taken again, so a line removed by hand stays removed until the app asks again. What
  it cannot take (a repository it cannot read, a name or a folder another project or the station itself holds) it publishes in
  `brigade-wanted-refusals.json` with its reason, and tries again five minutes later (`wanted/`). Nothing of the request reaches an
  agent but the line's checked words.
- `PLACES` is the number of cooks at once (4 by default).
- `CLONE` points at an existing clone; without it, the clone is `<BRIGADE_STATION_DIR>/<name>/depot`, which the station clones itself, with its own access, when it is missing (from GitHub, then GitLab): it says so once in its log; until the clone is there, the kitchen does not open the project and publishes that it waits for its clone (`wanted/`).
- The project's state and its agents' runs go to `<BRIGADE_STATION_DIR>/kitchen/<name>/`. Its worktrees go beside its clone, on every platform: `<dirname of CLONE>/.brigade-worktrees/<name>/`, never under `BRIGADE_STATION_DIR` (on macOS the sandbox forbids a cook that folder, so it could not write in its worktree there).
- Each ticket's folder, `<worktrees>/<n>`, is a repository of its own that borrows the clone's objects and shares nothing else (`repositories/`): an agent writes in its own folder only (`launch/partition.ts` on Linux, Claude Code's sandbox on macOS), never in the clone's `config`, `hooks` or references, nor in another ticket's folder.
- A closed or merged ticket keeps no worktree (`repositories/worktree-sweep.ts`). Each agent gets a temporary root of its own, which its relay removes once it is dead (`launch/agent-temp.ts`, `relay/relay.ts`); what the package bounds by age is in `runtime/paquet/tmpfiles/brigade-station.conf`.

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
(never taken). A ticket waits for the open tickets its body names with `Depends on #N`. Only tickets from the
repository's writers, labelled `accepted` by one, or the repository's own publication alert are taken
(`shared/trust.ts`). No agent gets a GitHub token and a ticket repository has no remote: what an agent needs of GitHub,
the kitchen reads with its own `gh` and writes in its prompt (`code-host/`).

Where each part of a turn lives:

| Part | Where it lives |
|---|---|
| The turn: read, decide, act; the policy as one pure function | `kitchen/kitchen.ts`, `kitchen/decide.ts` |
| Each project's turns on their own, a turn left behind | `project-turn/project-turns.ts` |
| The agents' prompts, and what the kitchen reads in their answers (`VERDICT:`, `DEPENDS:`, `PARK:`, `DONE:`, `SKETCHES:`, the JSON gestures) | `kitchen/agents.ts`, `kitchen/final-answer.ts` |
| The hidden scenarios of a ticket: `<station>/kitchen/<project>/scenarios/<ticket>.md`, one per `## ` heading, numbered in order. When the file exists the pass's prompt carries them (`agents/kitchen/pass-scenarios.md`); the pass writes `SCENARIO <n>: held` or `SCENARIO <n>: failed — <what happened>` for each before its verdict. One failed scenario, or a missing line, is a refusal (`try:N`) naming it; with no file the pass judges as before | `scenarios/scenarios.ts`, `kitchen/kitchen.ts` |
| Each agent run, a folder that outlives the kitchen; its cost on the quota | `kitchen/runs.ts`, `kitchen/run-cost.ts` |
| The tokens of every finished run (role cook, pass, manager, supervisor or closer; ticket or none; engine), one line each in `tokens.jsonl` of the project's kitchen state, written once per run. `BRIGADE_STATION_DIR=<station> node runtime/src/kitchen/main.ts tokens <project> --by-ticket` prints every ticket's tokens by role as JSON (`{"<ticket>": {"roles","total"}}`, runs with no ticket left out); the `spent:` label keeps the total. `tokens <project> --total` prints `{"roles","total","firstRunAt","checkedAt","hours"}` over every run, runs with no ticket included: `checkedAt` is the date of the base-branch commit that checked `[x] runs end to end` in the product doc (read from the project's clone, `null` while unchecked) and `hours` the time from `firstRunAt` to `checkedAt` (`docs/new-project-trial.md`). `node runtime/src/kitchen/main.ts tokens <project>` prints `{"timeZone","day","week"}` as JSON: each period (from `since`, the machine's local midnight of the day, or of the week's Monday) holds `roles` and `total` over every run recorded in it, runs with no ticket included, and `work`: `merged` tickets (the code host's merged PRs, kept ten minutes in `merged-prs.json`), `sentBack` by the pass (one line each in `sent-back.jsonl` of the project's kitchen state, written when the kitchen sends a ticket back; no ticket's comments are read), and `reworked` tickets (a cook run after an earlier cook run of the ledger) | `tokens/token-ledger.ts`, `token-report/command.ts`, `token-report/period-tokens.ts`, `trial-time/trial-time.ts` |
| An answer applied gesture by gesture, kept across a temporary GitHub error; the manager's retries; a shell lost by an agent | `kitchen/kept-answers.ts`, `kitchen/host-temporary.ts`, `kitchen/manager-retries.ts`, `kitchen/lost-shell.ts` |
| The manager's proof-of-concept state (`## Direction` › `### Proof of concept` of the product doc, read on the base branch, put after the tickets it judges) and the rule that follows (`agents/kitchen/manager.md`) | `epics/proof-of-concept.ts`, `shared/product-doc.ts` |
| The cook's plan on its ticket's card | `kitchen/cook-plan.ts`, `shared/cook-plan.ts` |
| The supervisor's `chef`, `blocked` and `kitchen` gestures | `kitchen/ask-chef.ts`, `ticket-store/github/kitchen-defect.ts` |
| The ticket's hidden scenarios. `agents/kitchen/scenarios.md` is the prompt of the scenarios writer, an agent launched as a pass (its engine, its read-only enclosure, the base branch's clone); its only input is the ticket's trusted text and the repository. At the turn after a ticket is taken, while its cook runs, and again whenever the ticket's body changes (`bodyDigest` of the ticket read), the kitchen starts one writer per ticket (in parallel, its runs in `scenario-runs/` of the project's kitchen state, so no turn waits for it). Its answer, one `## ` scenario per acceptance criterion (the criterion, a situation, the expected behaviour), is written to `scenarios/<ticket>.md` in that state, `<station>/kitchen/<project>/`, which every enclosure hides: the cook never reads it, and nothing of it goes into a prompt, a worktree, a pull request or a comment before the pass's verdict. The pass of the ticket starts once the file exists, or once the writer has failed, wrote no scenario, or run 20 minutes (a writer past that is stopped): the log says which, and the pass judges as before. The file and its `<ticket>.source` (the digest of the body it was written from) go when the ticket closes. Its tokens count as the pass's | `scenario-writer/keeper.ts`, `kitchen/kitchen.ts`, `kitchen/agents.ts`, `ticket-store/body-digest.ts` |
| A cook's take and end through its ticket repository; the clone's fetch of it | `repositories/ticket-cook.ts`, `repositories/ticket-fetch.ts`, `launch/ticket-git.ts` |
| A delivery kept, then pushed and its pull request opened; three failures park it for the supervisor | `repositories/kept-deliveries.ts` |
| A ticket served once: the delivery that served it kept until the ticket closes, no cook takes it again, no other delivery of it merged, each one closed naming the served one | `repositories/served-tickets.ts` |
| The previous report a cook sent back gets | `code-host/github/previous-report.ts` |
| The pass's own repository at the commit it judges | `repositories/review-repo.ts` |
| The sweep of closed tickets' folders | `repositories/worktree-sweep.ts` |
| The kitchen's own git: its rules and time limits | `shared/worktree-git.ts` |
| The kitchen's state files, written whole or not at all | `shared/read-json.ts` |
| A project with no CI, a CI stuck, the tries of a red CI, the logs a cook gets, a red read against the base's, a red base rerun | `ci/` |
| Epics: the split, one epic at a time per file zone, the epic's branch kept green and its final pull request | `epics/` |
| The station's disk, a sleep or a lost network, a step that keeps failing, a take that fails or sticks | `supervision/` |
| The reviews a human judges, the pass's proof, the captures and sketches | `design/`, `shared/design/` |

### The chef's approval

A pull request the pass approves that a review judged by a human holds (a risk zone, the screens, an epic's release) is
merged only on its judge's approval of that very change: the chef, or the human the review names. A risk zone judged by the
chef holds only a change that touches a leg of the lethal trifecta: the pass says so on its `TRIFECTA:` line, and a
change it says reopens none is merged with a mark to look at, which blocks nothing ([`../reglages.md`](../reglages.md)). The rules live in
`runtime/src/design/chef-approval.ts` and `runtime/src/shared/design/decisions.ts`, the states in
[`../design-review-flow.md`](../design-review-flow.md). `chef-approval.ts` is itself a risk zone of this repository's
`.brigade/kitchen.json`, and so is `.github/`: its workflows use the publication secrets and write to the repository's
actions and issues (#5200). The request names the commit the pass judged and a fingerprint of the change it covers; the
kitchen merges that commit only, with the CI read for it, and asks again only when a covered file changed. No agent
gesture adds or removes `approved`, nor lifts the `parked:chef` of an approved ticket.

The pass also ends its answer with a ```` ```diagram ```` block: a before/after diagram of the delivery (at most six parts, the same on both sides, named for the judge and never by a file, and links; each changed part marked and naming its files) and the one question its human judge answers, in one plain sentence, with the pass's recommended answer and why first, then the others (read by `mergeOrAsk` in `design/chef-approval.ts`, format in `shared/design/diagram.ts`). `mergeOrAsk` keeps it in the review request comment; the review page, [reglages.md](../reglages.md), tells the rest.

Every criterion has its test, but the cook breaks the code on purpose, and says so in its short report, only for code
that decides a merge, an approval or security, or that could lose work or data; elsewhere, only when its ticket asks (#5040). A proof missing from the
report is never enough for the pass to refuse: it first checks the criterion from the code, the tests and the green CI,
and refuses a real fault, a test that proves nothing, or an important criterion nobody can check, and that serious
code's missing proof when it cannot check it itself. The rules live in `agents/kitchen/cook.md` and
`agents/kitchen/pass.md`.

The kitchen's way of coding, on every project (#6449), is one text told as it is to every cook and to the pass:
`agents/kitchen/self-documenting-code.md` (its tests: `runtime/test/self-documenting-code.test.ts`).

## The closer

Once a project has `MERGES_PER_PASS` = 20 merges on its base since its last closing issue, none is open and none was
opened in the last 24 hours, the kitchen opens one closing issue (`runtime/src/closing/closer.ts`): an ordinary ticket
that a cook takes like any other, whose body gives the drift, the ticket times, the candidates (dead exports, duplicated
passages) with their files, and the criteria: its diff removes more lines than it adds, deletes the outdated code of its
files (comments, commented-out code, stale names), and removes no more than `closer.maxRemovedLines` (500 by default)
lines. The settings are those of `.claude/brigade/projet.json` on the base ([`reglages.md`](../reglages.md)); when it
opens none, the station publishes why in `closers` of its `en-service` file.

## One station per project

Only one station at a time should work on a project. Its **lock** is a git reference in the project's repository on
GitHub, `refs/brigade/station`, which points to a commit that names its holder: a station's random ID or `stopped`
(`lock/`). It is read with `git ls-remote` and moved with a lease on the commit read, so of two stations that take a free
lock at once exactly one gets it; it is never deleted. The station's log says when a lock changes, and `en-service` gives
each project's as `"locks": {"<project>": "held" | "elsewhere" | "stopped" | "unknown"}`. **Nothing is enforced yet**
(part A of the plan above): every project's turn runs as before, whatever its lock says.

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

## Running a project's second on the station

A station runs the second of a project it serves (#6669), the same one as the computer's Second tab: the role `app/src/second/role.md`,
the hooks that give it the project's queue, the parking command, the kitchen's gestures and the blockage question
(`app/src/second/hooks-of-second.ts`), and the engine the station's settings name (`app/src/engine/`), Claude or Codex. One command, in
the terminal of the station:

```bash
/usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/commands/second.ts <project>
```

Run it as the station's account (`brigade` on a Linux station, the account that logged the station in on macOS and Windows) and with the service's environment: `BRIGADE_STATION_DIR` (the command refuses to start without it and says so), `BRIGADE_STATION_SETTINGS` and the engine's token file (`/etc/brigade/jeton.env`, `/etc/brigade/codex.env` on Codex), so that it finds the station's engine and `gh` logins. On a Linux station, one line that does it, with the service's values:

```bash
sudo -u brigade -H bash -c 'set -a; . /etc/brigade/jeton.env; BRIGADE_STATION_DIR=/var/lib/brigade BRIGADE_STATION_SETTINGS=/var/lib/brigade/station-reglages.json exec /usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/commands/second.ts "$0"' <project>
```

`<project>` is the project's name in `/var/lib/brigade/kitchen/projects`. The second starts in the project's checkout on the station, with
the station's `gh` and engine login, and takes the checkout's last thread back as the computer's tab does (a new session when the engine
refuses to resume). The command exits with the engine's own code, 2 when it was called wrong or the station does not serve the project (it
names it), and 1 when the project's `engines` do not allow the station's engine, or when a tool the second needs is missing or not logged in
(`git`, `gh`, the engine): it names each one with how to get it, in the words of the computer's prerequisites. The blockage hook reads a
view of the project that only the app writes; on a station that view is not there, and the hook says so in the second's context instead of
staying silent. The station package carries the app modules the command loads, and `app/src/second/role.md`, beside `runtime/`: the
`.deb` under `/usr/lib/brigade-station/app/`, the macOS archive and the Windows zip as `app/` beside `runtime/`
(`runtime/paquet/archives.ts`), which `installer-station.sh` and `installer-station.ps1` put in place with the runtime. It is no part of
the kitchen, so it lives in `runtime/commands/`.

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
| `BRIGADE_TERMINAL_PORT` | `7443` | The port of the station's terminal for the phone (`terminal/`), opened once the station is paired with the app; `0` lets the system choose |
| `BRIGADE_TERMINAL_ADDRESSES` | none | Names or addresses, comma separated, published after the machine's own in `terminal.json` (a VPN name, for example) |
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
  export only its tests call fails `runtime/test/services/services.test.ts`.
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
  `runtime/src/shared/no-prompt.ts` (`GIT_TERMINAL_PROMPT=0`, a failing askpass, `GH_PROMPT_DISABLED=1`, `ssh -o
  BatchMode=yes`). A module that imports `node:child_process` directly fails `test/sans-invite.test.ts`.
- **A rule the kitchen must keep in every state is judged by the simulation** (`runtime/test/simulation/rules.ts`, [`simulation.md`](simulation.md)),
  not only by the test of the ticket that taught it. A change that fixes a failure the simulation found removes its
  `finding` line from `replays.ts`.
- **Cooks do not write `CHANGELOG.md`**: the changelog is the release notes `publier-app` writes from the merged PR (an epic's "What changes for the user", a lone ticket's title); an epic's release raises the app's minor version, a lone ticket's the patch. Design: [`2026-11-27-epic-branches-design.md`](../superpowers/specs/2026-11-27-epic-branches-design.md), plan: [`2026-11-27-epic-branches.md`](../superpowers/plans/2026-11-27-epic-branches.md).
- **A conflict with the base is resolved by the ticket's cook**, in its own branch: it merges the base, resolves the
  conflicts and commits the merge. A conflict is never handed to a new ticket.
