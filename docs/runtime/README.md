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

## What runs

| File | What it does |
|---|---|
| `kitchen/main.ts` | The entry point: reads `<BRIGADE_STATION_DIR>/kitchen/projects` at every turn and runs one turn per project |
| `kitchen/kitchen.ts` | One turn of a project: reads what finished agents left, reads GitHub, decides, acts (merge, try count, places, risk zones) |
| `kitchen/decide.ts` | The whole policy as one pure function: from GitHub's state and the running agents, the gestures of the turn |
| `kitchen/github.ts` | What the kitchen reads and writes on GitHub, through `gh` |
| `kitchen/agents.ts` | The agents' prompts and what their answers ask for |
| `kitchen/runs.ts` | Each agent run is a folder under the project's state, launched through the relay (`relais.ts`): it outlives the kitchen, and a restarted kitchen finds it again |
| `kitchen/projects.ts` | The projects file |
| `design/review-file.ts` | The design review's setting (`readSettings`), `review.json` and `sketches.json` (`parseReview`, `parseSketches`), the hash of what the chef sees, and the request and answer markers. No `node:` import: the app uses it too |
| `design/settings-of-base.ts` | Reads `.brigade/kitchen.json` on the base branch: missing is `auto`, a failing Git command is unreadable (nothing merges), logged once |
| `design/captures.ts` | A delivery's captures, checked before the pass (`checkCaptures`, `capturesGate`): `docs/captures/<n>/review.json` and its PNG files are read from the commit (never the worktree), must be valid (PNG signature, mode `100644`, 1 MB at most, no link) and current (nothing in `screens` changed since `source`, but a clean update from the base). Bad captures send a lone ticket or an epic's captures ticket back to a cook (a counted try), or open one captures ticket for an epic's final PR. Off in `auto`. Agents' design rules: `agents/kitchen/design-{cook,pass,manager}.md`, added to the prompts in `chef` only. In `chef` it also checks a round of sketches (`checkSketches`: `docs/captures/<n>/sketches/` holds `sketches.json` and the PNG files it names, and nothing else differs from the base) and what a delivery leaves after a choice (`checkChosen`: no `sketches/` folder; an epic's choice ticket also `direction.md` and `direction.png`, which the epic's captures ignore), and counts an epic's final PR without captures as one of its tries (#4908) |
| `no-ci.ts` | The issue opened when a project's pull requests have no CI |
| `chef-approval.ts` | The chef's approval: what an answer approves, what change it covers, the request, the merge on the exact head (a risk zone). A delivery whose screens change is asked as a design review: one request listing the screens, the protected files and the release; the captures and the fingerprint are read again on the head just before the merge (#4907) |
| `design/decisions.ts` | `reviewState` (ask, wait, approved, send-back, from the trusted comments and the current `pr`, `images` and `change`) and `requestBody`. Only the app's `brigade:design-answer` naming the current values counts: `merge` and `gesture=merge` never approve a design review. A send-back gives a lone ticket's cook the chef's words (no try counted) or opens one child on an epic; the kitchen's `The kitchen: the chef asked for a change` comment records it, so a new request follows only a new version (#4907). `sketchesState` reads a round of sketches: asked, chosen (with the chef's words) or others; only an answer naming the latest request's `images` counts (#4908) |
| `red-against-base.ts` | A red CI read against its base's: the tests only the ticket fails, or a wait for the base with no try counted (#4924) |
| `worktree-sweep.ts` | Every ten minutes, removes the worktrees of closed tickets (#4658) |

The design review's spec is [`2026-11-29-app-design-and-review-design.md`](../superpowers/specs/2026-11-29-app-design-and-review-design.md), its plan [`2026-11-29-app-design-and-review.md`](../superpowers/plans/2026-11-29-app-design-and-review.md).

`runtime/src/kitchen/` stays under 1,000 lines (`runtime/test/kitchen/kitchen.test.ts` counts them): a safeguard
the kitchen needs lives in its own module (`bac-a-sable/kitchen-launch.ts`, `bac-a-sable/kitchen-sandbox.ts`,
`porte-journal.ts`), and the kitchen only calls it.

The code the kitchen reaches stays under 10,000 lines: `runtime/test/kitchen/taille-du-code-atteint.test.ts` follows the imports from each entry point of the table below (and `kitchen/main.ts`), sums the lines of the files it reaches, and fails above the limit, printing the total and the biggest files.

The rest of `runtime/src` is only what the kitchen imports, directly or not, and the programs the kitchen, the package's systemd units and `installer-station.sh` launch beside it. `runtime/test/kitchen/fermeture-des-imports.test.ts` fails when a
file of `runtime/src` is not reached from `kitchen/main.ts`, an `ExecStart` of `runtime/paquet/systemd/` or the installer's Max connection (by an import, a `new URL("./x.ts", import.meta.url)` or a quoted sibling name):

| Entry point | Launched by |
|---|---|
| `relais.ts` | the kitchen, for each agent |
| `station/tenir-portes.ts` | `brigade-station-porte.service`: the station's network gates |
| `mise-a-jour/main.ts` | `brigade-station-mise-a-jour.timer`: the station's update |
| `connexion-max/connecter-cli.ts` | `installer-station.sh`, under Linux: the Max connection of the station's account |
| `bac-a-sable/crochet-bash.ts`, `bac-a-sable/crochet-brigade.ts` | the agent's hooks, through its settings |

## Declaring a project

One line per project in `<BRIGADE_STATION_DIR>/kitchen/projects`, read again at every turn — no restart:

```
<name> <owner/repo> <base> [PLACES=<n>] [CLONE=<path>]
```

- `PLACES` is the number of cooks at once (4 by default).
- `CLONE` points at an existing clone; without it, the clone is `<BRIGADE_STATION_DIR>/<name>/depot`.
- The project's state and its agents' runs go to `<BRIGADE_STATION_DIR>/kitchen/<name>/`. Its worktrees go beside its clone, on every platform: `<dirname of CLONE>/.brigade-worktrees/<name>/`, never under `BRIGADE_STATION_DIR` (on macOS the sandbox forbids a cook that folder, so it could not write in its worktree there).
- A closed or merged ticket keeps no worktree: the kitchen sweeps the worktrees folder every ten minutes and removes those of closed tickets (not one in the kitchen, not one it cannot read). The station unit has a private `/tmp` (`PrivateTmp=yes`), emptied when the unit stops, and each package update restarts it.

What the project's base branch declares, read before each turn:

- `.brigade/kitchen.json` — its risk zones, `{"risk": ["runtime/"]}`: a pull request that touches one waits for the
  chef's merge; `"release": "auto" | "chef"` says who merges an epic's pull request (default `auto`: the pass);
  `"design": "auto" | "chef"` (default `auto`; an unknown value counts as `chef` and is logged) and `"screens": ["app/src/vue/"]`
  (prefixes like `risk`) are the design review's setting, and in `auto` its checks are off. A file missing from the base
  is the defaults. If Git cannot read the file, or its JSON is invalid, no pass starts and nothing merges in that project
  (a cook still starts) until it is fixed; the reason is logged once. A pass that was running then merges nothing: its
  ticket stays `in-pass` and is judged again (#4905);
- `.claude/brigade/reseau` — its network allowlist, one host per line (see [`bac-a-sable.md`](bac-a-sable.md)). The
  kitchen publishes it to `<BRIGADE_STATION_DIR>/kitchen/<name>/network.json`, where the station's gate reads it.

## On GitHub

The kitchen keeps no memory: a restarted kitchen reads the same state and decides the same thing. A ticket's state
is its labels: `fire` (ready), `taken` (a cook works on it), `in-pass` (its pull request is judged), `parked` and
`parked:chef` (it waits; `approved` beside `parked:chef` means the pass approved its pull request, which waits for the
chef's merge), `try:<n>` (the number of cooks that tried it, three at most), `prio:<n>`, and `idea`, `epic`, `human`
(never taken). A ticket waits for the open tickets its body names with `Depends on #N`. Only tickets from the
repository's writers, or labelled `accepted` by one, are taken.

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
unparked, the ticket publishes its kept delivery again, with no cook. The rules live in `runtime/src/kept-deliveries.ts`.

A round of sketches (`chef` projects only, spec 8.6) is kept the same way, as another kind of delivery: a cook's last line
`SKETCHES: <question>` counts when the question is the one of `sketches.json` and the checked files are the only change
(`design/captures.ts`; any other case is a counted send-back). The kitchen pushes the branch, opens no pull request, posts
`Parked for the chef: choose a direction. <question>` with the `brigade:design-sketches` marker, adds `parked:chef`, then
removes `taken`; after a failure or a restart it finishes only what is missing, and three failures in a row park the ticket
for the supervisor as above. An answer changes no `try:` label: `others` allows a new round, `choose` is read by the next
cook with the ticket's comments; a delivery that still has `sketches/`, or a further `SKETCHES:` after a choice, goes back to
a cook as a counted try. An answer for older images has no effect: the ticket waits for the chef again.

The cook's report replaces the description of the pull request at each delivery, and the pass judges only that
description. So a ticket sent back with its pull request still open is cooked with the previous report (#4920): its
cook gets the ticket, then `agents/kitchen/cook-again.md` and the current description in a fenced block, marked as
data to read, never a command. Those instructions ask for one complete report for the whole delivery, criterion by
criterion: keep the earlier proofs that are still true, redo those the correction makes out of date, say which ones were
kept, and never claim to have redone one that was not. A first delivery's cook gets `agents/kitchen/cook.md` and its
ticket only, as before. Only the ticket's own pull request is read (headed by `cook/<n>-github` in the project's
repository) and only when a writer of the repository or the kitchen's own account opened it; its secrets are masked
and its Brigade markers made inert, as in the report the kitchen writes. A description that is not given, or cannot be
read, is said in the kitchen's log, and the cook works as on a first delivery. A report that is empty or too short
(under 40 characters) still leaves the description as it is, and the ticket says so. The rules live in
`runtime/src/previous-report.ts`.

A served project needs a CI on its pull requests: the kitchen never merges a delivery with no test verdict. A pull request
with no check (ten minutes after it opened, so that a CI which has not started is not mistaken for none) is neither
reviewed nor merged and its ticket stays `in-pass`; the kitchen opens one `parked:chef` issue in that project saying how
to add one (a workflow on `pull_request` that plays the tests, `permissions: contents: read`, no secret).
The kitchen also reads each `epic`'s split state (a `The kitchen's manager: split into` comment, `Split by the manager into` before #4878) and the `epic/<n>` branches of
the repository; a pull request headed `epic/<n>` belongs to epic `<n>` (#4697). With no uncalibrated ticket and a short rail, the manager is called on the top `epic` not yet split (never on a
split one) and splits it whole: up to 30 children, opened `fire` at the epic's priority, and the branch `epic/<n>` created from
`main` before they open (#4700). The supervisor no longer splits epics. The design is in
`docs/superpowers/specs/2026-11-27-epic-branches-design.md`, its plan in `docs/superpowers/plans/2026-11-27-epic-branches.md`.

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

An epic's final PR has the three-try limit of a ticket (#4908, `runtime/src/epics.ts`, in `auto` too). A pass refusal, a red
CI (not a conflict), or missing or old captures adds one to the epic's own `try:<n>`, once for each PR head: the kitchen
writes `The kitchen: try <n>/3 of this epic's pull request, at <head>: <reason>` on the epic and reads it back, so a turn
read again or a restart counts nothing more. At the third the epic gets `parked` (for the supervisor) and no child opens.
The chef's send-backs and conflicts do not count. A captures ticket that fails three times is parked itself, and none opens
while it is open.

A red CI is first read against its base's (`main`, or `epic/<n>` for a child: the checks of its head). The failing tests are
the `✖ <name>` lines of the failed jobs' logs. If every failing test also fails on the base, the ticket loses no try and no
cook is sent: it stays `in-pass`, its comment says so and names the tests, and it waits for the base to be repaired. Once the
base's head is green, the kitchen merges it into the ticket's branch and pushes, so the CI runs again, with no try counted
(a conflict goes back to a cook as any conflict does). If at least one test fails only on the ticket, it goes back to a cook as
usual and the message names only those tests. When the base's result is missing, unfinished or unreadable (including a failed
base job whose log names no test), the kitchen guesses nothing: it waits at most 15 minutes, then sends the ticket back as
before. The waits are kept in `base-waits.json` in the project's state, so a restart does not reset the 15 minutes or repeat
the comment (#4924).

A red `epic/<n>` branch (#4923; `runtime/src/epic-ci.ts`): the kitchen reads the latest run of each workflow on the
branch's head commit (`tests.yml` also plays on a `push` to `epic/**`, so the branch has a full result). Once every run
is over and one is red, while `main` is green, the epic gets one child, `Epic #<n>: repair the red branch epic/<n>`, at
`prio:0`, naming the failing jobs and their failing tests; it is cooked on `epic/<n>`. The open child is the only memory:
no second one opens while it is open, restart or not. A red `main` keeps its own repair, and the epic waits for it.
**Chosen: `main` is merged into the red branch when `main` turns green**, rather than a second repair ticket for the same
failure: the fix already exists, so a cook would only redo it and conflict with it. The merge is pushed with no ticket; the
new head is judged on its own result, and a ticket opens only if it is still red (or if the merge conflicts: the ticket
then says to merge `main` too).

An `in-pass` epic with no open child and a finished CI gets a pass on its PR, which judges the whole diff against the epic's
"Done when" and writes `## What changes for the user`; the kitchen puts that section in the PR's body (a later pass
replaces it). Approved, the PR is merged and `Closes #<n>` closes the epic, unless it touches a risk zone, or the
project declares `"release": "chef"` in `.brigade/kitchen.json` (default `"auto"`): the epic then gets `parked:chef` +
`approved` and is merged on the chef's `merge` answer, as a risk-zone PR is. Refused (or red, or no verdict), the PR gets one
child carrying the reason and the epic stays `in-pass` (#4702); the epic records the refusal, the red CI or the conflict in a
comment (`The kitchen: <reason>. Child #<c> is opened for it.`). An epic whose chef answers its request with anything but an
approval gets one child, `Epic #<n>: the chef's answer on PR #<pr>`, carrying the chef's exact words, and goes back
`in-pass`; a child of that title already open (a restart) is not opened again.

### The chef's approval

A pull request the pass approves that touches a risk zone, or an epic's when the release is the chef's, is merged only on
the chef's approval of that very change (#4878). The rules live in `runtime/src/chef-approval.ts`, itself a risk zone of
this repository's `.brigade/kitchen.json`.

- **The request.** The kitchen posts `The pass approves PR #<pr>, but <why>: it waits for the chef to merge it.`, then,
  on its own last line, `<!-- brigade:merge-request pr=<pr> change=<hash> -->`, then labels the ticket `parked:chef` +
  `approved`. `change` is `git patch-id --verbatim` of the pull request's own diff from its merge base with the base
  branch (renames not followed, binary content included): over the files in risk zones, or the whole pull request when
  the release is the chef's. The request comes before the labels: a kitchen stopped between the two finds its request
  standing at its next turn and only puts the labels, without asking the chef twice.
- **The chef's answer.** An approval is an answer whose marker says `gesture=merge`, or a comment whose whole text is
  `merge` (any case, a final full stop allowed), once the known `<!-- brigade:reponse … -->` line is removed. Any other
  text is a request. An answer counts only for the latest request posted before it and only for the pull request it
  names; the latest answer wins. The kitchen's own comments are never answers: every comment of an agent's gesture starts
  with `The kitchen's <role>: `, and every text the kitchen posts has its Brigade markers made inert (`&lt;!--`), but for
  its request's marker. A marker counts only at the very start of an answer, or on the request's last line.
- **The merge.** Just before merging, the kitchen fetches, computes the fingerprint again on the exact head it merges and
  names that head (`gh pr merge --match-head-commit`), so GitHub refuses it if the branch moved. A different fingerprint
  (a change in a risk file, a file added to a risk zone) merges nothing: the ticket goes back `in-pass`, the pass judges
  the new version, then the chef is asked again. A clean update from the base keeps the pull request's own diff, so the
  approval stays. A request with no fingerprint (posted before #4878) is asked once more.
- **What cancels it.** A refusal by the pass (`… refused by the pass: <reason>`, the last one before parking for the
  supervisor included, and on an epic its record) cancels every earlier approval. A red CI or a conflict cancels none: the
  fingerprint decides.
- **What agents cannot do.** No agent gesture adds or removes `approved`, nor unparks or closes a ticket that has
  `approved` and `parked:chef`, nor removes its `parked:chef`. On the chef's answer (the app removes `parked:chef`), the
  kitchen merges, sends the ticket back to a cook with the chef's words, or, on an epic, opens the child above.
- **A closing is checked.** Every ticket the kitchen closes (supervisor, an accepted `DONE:` proof, an epic, a child
  merged into its epic) is closed first, then its state is read back from GitHub; only a ticket read `closed` gets its
  comment (`Closed: <reason>`). A closing refused, failed, or answered while the ticket stays open posts once
  `The kitchen could not close this ticket: <reason>` (a retry that fails the same way posts nothing new) and is never
  logged as closed (`runtime/src/checked-close.ts`, #4941).

## Where it runs

| Station | What starts the kitchen |
|---|---|
| A Linux server (the box) | The Debian package `brigade-station` ([`runtime/paquet/`](../../runtime/paquet/README.md)): `brigade-station.service` runs `src/kitchen/main.ts` with `BRIGADE_STATION_DIR=/var/lib/brigade`, agents in `bwrap`, the unit reaching only localhost; `brigade-station-porte.service` holds the gates, its only way out. Installed by `installer-station.sh` ([`docs/installation-station.md`](../installation-station.md)) |
| A Mac | The app, which runs it as this computer's station (`PRINCIPAL`, `app/src/workstation/role.ts`), or the launchd agent `installer-station.sh` writes. Agents run in Claude Code's sandbox: [`mac-new-kitchen.md`](mac-new-kitchen.md) |
| Windows | `installer-station.ps1` starts it. No sandbox is available there: the kitchen launches no agent, and says why in the station's log |

Once started, the kitchen writes `<BRIGADE_STATION_DIR>/en-service` (its version, its pid, since when, the projects
it serves) and rewrites it when that changes: the station's update keeps a new version only when the kitchen says it
is in service on it, and the app reads it too. Stopping the kitchen stops no agent: each one finishes under its relay,
and the next kitchen takes it back (`KillMode=process`).

The box's update: every ten minutes `brigade-station-mise-a-jour.timer` installs the latest `station-<version>`
release; if the kitchen does not say it is in service on it within two minutes, or serves fewer projects than before,
the previous package comes back. `gel=oui` in `/var/lib/brigade/reglages` freezes the version.

## Variables

| Variable | Default | What it sets |
|---|---|---|
| `BRIGADE_STATION_DIR` | required | The station's folder: `kitchen/projects`, each project's state, `en-service` |
| `BRIGADE_KITCHEN_TURN_SECONDS` | `60` | Time between two turns |
| `BRIGADE_CLAUDE_BIN` | `claude` | The `claude` the agents run (the tests give a fake one) |
| `BRIGADE_GH_BIN` | `gh` | The `gh` the kitchen runs |
| `BRIGADE_STATION_PORTES` | none | The gates' ports file: the kitchen and each project go out through their gate |
| `BRIGADE_SANDBOX_BIN`, `BRIGADE_SANDBOX_HIDDEN` | none | `bwrap`, and the folders it hides from agents (Linux) |
| `GH_TOKEN`, `GITHUB_TOKEN` | none | The kitchen's own GitHub token; never given to an agent |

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
  `runtime/src/sans-invite.ts` (`GIT_TERMINAL_PROMPT=0`, a failing askpass, `GH_PROMPT_DISABLED=1`, `ssh -o
  BatchMode=yes`). A module that imports `node:child_process` directly fails `test/sans-invite.test.ts`.
- **Cooks do not write `CHANGELOG.md`**: the changelog is the release notes `publier-app` writes from the merged PR (an epic's "What changes for the user", a lone ticket's title); an epic's release raises the app's minor version, a lone ticket's the patch. Design: [`2026-11-27-epic-branches-design.md`](../superpowers/specs/2026-11-27-epic-branches-design.md), plan: [`2026-11-27-epic-branches.md`](../superpowers/plans/2026-11-27-epic-branches.md).
- **A conflict with the base is resolved by the ticket's cook**, in its own branch: it merges the base, resolves the
  conflicts and commits the merge. A conflict is never handed to a new ticket.
