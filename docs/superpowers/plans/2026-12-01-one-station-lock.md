# One Station Per Project (the Lock) Implementation Plan

> **For agentic workers:** this plan is carried out by Brigade's kitchen. Each task is one ticket, except tasks 2 and 3, which are one ticket together: a CI test refuses a file of `runtime/src` that nothing uses. The second files part A's two tickets. Part B is an epic that the manager splits by task. Steps use checkbox (`- [ ]`) syntax for tracking. No session carries it out itself.

**Goal:** Only one station at a time works on a project, whatever its version of the project list, with a safe way to hand a project over or replace a computer.

**Architecture:** A git reference in each project's repository (`refs/brigade/station`) points to a commit computed from the holder's random ID. Every change to it uses `--force-with-lease`. Everything the kitchen does to a project goes through `gh`, `git push` or an agent launch, so one guard around these three checks the lock. `kitchen.ts` gets one line, to launch nothing new while the project is handed over.

**Tech Stack:** TypeScript on Node 26 with no build, `node:test`, git 2.39 or later, `gh`.

**Spec:** [`docs/superpowers/specs/2026-12-01-shared-config-design.md`](../specs/2026-12-01-shared-config-design.md), step 1 and the sections "The lock" and "Remove, move, replace a computer". This plan covers step 1 only.

## Global Constraints

- The lock is `refs/brigade/station`, never a branch or a tag. It is **never deleted**. A station takes it only if it has never existed; after that, only the holder or the user moves it.
- Every change uses a lease on the exact commit that was read (`""` for "has never existed"). Any error is a refusal, and the lock is read again before anything is said.
- The lock's commit holds only a random ID. No name, account, path or machine data leaves the station.
- Agents get no token and no way to move the lock. Only the lock on GitHub counts, never a local reference.
- A station that does not hold the lock, or cannot read it, launches, pushes, publishes, labels and merges nothing for that project. No try is lost, no work is deleted, and the chef is never asked a technical question. **This is only enforced from part B.**
- `runtime/src/kitchen/` stays under 1,000 lines (970 on 1 December, before this work). `app/src` stays at 30,000 or less (29,388); this plan adds **200 lines at most** there. No limit is raised. Count again before each epic is filed.
- It works with git 2.39 and on Linux, macOS and Windows, and keeps the rules and tests of #5078, #5100 and #5090. Start `runtime-windows` (and `app-windows` for part B) by hand on each branch **before** its merge.
- Every new file of `runtime/src` is used by its own ticket (`runtime/test/kitchen/fermeture-des-imports.test.ts`).
- New files under `runtime/src/lock/` are a risk zone (task 1), so the chef approves these merges. Code, docs and the app's text are in English.

## What changes from the spec

1. **Two releases, not one.** In part A, the stations take and report the lock, but **work exactly as today**. Part B enforces it. Without this, a repository whose rules refuse the reference would stop being cooked at the update, with no warning.
2. **The app gets a way to take a project back in part B.** The spec only shows the holder in step 1. But from part B, a replaced Mac or a reinstalled server would otherwise be locked out of its own projects until step 3.
3. **A copied station folder is detected** (task 1). Migration Assistant or a restored backup could otherwise give two computers the same ID, so both would hold the lock.

The chef approved these three changes on 1 December.

## Review Focus

1. A station folder copied to a second computer: the second one gets a new ID and cooks nothing held by the first (task 1).
2. A repository that refuses the reference: part A still cooks and reports it; part B cooks nothing and says why (tasks 3 and 4).
3. The network drops after an agent ends: its result stays on the station, with no try lost, and is handled once the lock can be read again (task 4).
4. The user moves the lock while the holder is finishing: the holder's change is refused and nothing is overwritten (task 5).
5. The station restarts just after it passes the lock on, before it clears its request: the request is cleared, and nothing moves again (task 5).

---

# Part A: take and report the lock (nothing is enforced)

### Task 1: The station's ID

**Files:**
- Create: `runtime/src/lock/station-id.ts`
- Modify: `.brigade/kitchen.json` (add `"runtime/src/lock/"` to `risk`), `runtime/src/kitchen/main.ts` (5 lines at most: read the ID when the kitchen starts, and log a problem once; every project is still served), `docs/runtime/README.md`
- Test: `runtime/test/lock/station-id.test.ts`

**Interfaces:**
- Produces: `stationId(stationDir: string, machine?: () => string | null): string` (32 lowercase hex characters), and `class StationIdProblem extends Error`.

The ID is in `<stationDir>/kitchen/station-id.json`, as `{"format":1,"id":"…","machine":"…"|null}`, mode `0600`. It is created once with the `wx` flag. `machine` is a SHA-256 of `"brigade station\n"` followed by the machine's ID (Linux: `/etc/machine-id`; macOS: `IOPlatformUUID` from `/usr/sbin/ioreg -rd1 -c IOPlatformExpertDevice`; Windows: `null`). It never leaves the machine, and is never logged.

- [ ] **Step 1: Write the failing tests**
  - `"a station keeps its ID"`: two calls give the same ID, matching `/^[0-9a-f]{32}$/`; two folders give different ones.
  - `"two first calls at once agree on one ID"`: run from two processes.
  - `"an unreadable or invalid file is an error, never a new ID"`: `assert.throws(() => stationId(dir, () => "m1"), StationIdProblem)`, with the file unchanged, for broken JSON, an invalid ID, a link and a folder.
  - `"a folder copied to another computer gets a new ID"`: `notEqual(stationId(dir, () => "m2"), idOnM1)`. The old file is kept as `station-id.copied-<time>.json`, and one log line says that the folder came from another computer.
  - `"a problem with the ID is logged once when the kitchen starts, and every project is still served"`, on a real `main.ts` run on a temporary station.
  - `"an unknown machine on either side keeps the ID"`: `() => null`, then `() => "m1"`, and the reverse.
- [ ] **Step 2: Run them.** `cd runtime && node --test test/lock/station-id.test.ts`. Expected: all fail, because the module does not exist.
- [ ] **Step 3: Write `stationId`.** Read only a plain file, with `lstat` first, as `plain` does in `worktree-git.ts`. A crash while writing the new file must never leave a partial ID file.
- [ ] **Step 4: Run them again.** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — A station's own random ID`

### Task 2: Read and move the lock (one ticket with task 3)

**Files:**
- Create: `runtime/src/lock/lock.ts`
- Modify: `runtime/src/shared/worktree-git.ts` (errors, below)
- Test: `runtime/test/lock/lock.test.ts`

**Interfaces:**
- Consumes: `gitCli(env, clone): Git`.
- Produces:
  - `LOCK_REF = "refs/brigade/station"`, `STOPPED = "stopped"`, and `type Holder = string` (a station ID or `STOPPED`)
  - `markOf(holder: Holder): string`: the commit's SHA-1, computed with no git and no network. The app uses it too.
  - `readLock(git: Git, clone: string): Promise<string | null>`: the commit on GitHub, or `null` if there has never been a lock. It throws if it cannot tell.
  - `moveLock(git: Git, clone: string, from: string | null, to: Holder): Promise<"moved" | "changed">`. It reads the lock again after a refused push: `"changed"` if it is no longer `from`, otherwise the error is thrown.
  - In `worktree-git.ts`: `class Undecided extends Error`, and `GitTimeout extends Undecided`. `timedOut(error)` is true for any `Undecided`, so every place that treats a time limit as "no answer" also covers a missing lock. Its name does not change.

The commit's content is exactly, with `\n` line ends and `<holder>` replaced:

```text
tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904
author brigade <brigade@localhost> 1000000000 +0000
committer brigade <brigade@localhost> 1000000000 +0000

brigade station <holder>
```

To write it: `git mktree` with empty input, then `git hash-object -t commit -w --stdin`. Its result must equal `markOf(holder)`, otherwise nothing is pushed. To move it: `git push --force-with-lease=refs/brigade/station:<from, or empty> origin <mark>:refs/brigade/station`. An empty mark or source is an error **before** any push, as it would delete the reference. A repository that uses SHA-256 is not supported: `readLock` throws and says so.

- [ ] **Step 1: Write the failing tests**, with real local repositories and two clones:
  - `"every machine computes the same commit"`: `assert.equal(markOf("a".repeat(32)), <what git hash-object prints in a new repository>)`, and the same in a repository with `i18n.commitEncoding=latin1`.
  - `"a free lock is taken by only one station, 20 times out of 20"`: both call `moveLock(git, clone, null, …)` at the same time. Exactly one result is `"moved"`, and `readLock` returns its mark.
  - `"an old view changes nothing"`: a station with an old `from` gets `"changed"`, and the lock has not moved. This also covers a lock that changed holders and came back.
  - `"the lock passes straight from one station to another, and to stopped"`.
  - `"nothing can delete the lock"`: `moveLock` rejects an empty or invalid holder, and `git ls-remote` still shows the lock.
  - `"a refused push with an unchanged lock is an error, not a move"`: a `pre-receive` hook refuses the reference; assert a rejection and the same `readLock` result.
  - `"a lock that cannot be read is never taken for a free one"`: with an unreachable origin, `readLock` rejects.
  - `"a local reference does not count"`: a local `refs/brigade/station` does not change what `readLock` returns.
- [ ] **Step 2: Run them.** `cd runtime && node --test test/lock/lock.test.ts`. Expected: all fail, because the module does not exist.
- [ ] **Step 3: Write the module and the error classes.**
- [ ] **Step 4: Run these tests, `test/git-time-limit.test.ts` and `test/worktree-git.test.ts`.** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — Read and move a project's lock`

### Task 3: Every station takes the lock and reports it (one ticket with task 2)

**Files:**
- Create: `runtime/src/lock/project-lock.ts`
- Modify: `runtime/src/kitchen/main.ts`, `runtime/src/mise-a-jour/en-service.ts`, `docs/runtime/README.md` (a new section, "One station per project")
- Test: `runtime/test/lock/project-lock.test.ts`, and a `main.ts` run on a temporary station

**Interfaces:**
- Consumes: tasks 1 and 2.
- Produces:
  - `type LockState = { state: "held" | "elsewhere" | "stopped" } | { state: "unknown"; reason: string }`
  - `projectLock(options: { git: Git; clone: string; id: () => string; log: (line: string) => void }): { check(): Promise<LockState>; last(): LockState | null }`. `check()` takes a lock that has never existed. It never throws; it returns `unknown` instead. It logs only when the state changes.
  - `EnService` gets an optional `locks?: Record<string, LockState["state"]>`. An older reader ignores it, and a missing or invalid value reads as absent. The private reason goes only to the log.

In part A, `main.ts` calls `check()` before each project's turn, and **runs the turn whatever the result**. Its log says `the lock is held by this station`, `the lock is held by another station; this station still cooks (not enforced yet)`, or `the lock is unknown: <reason>; this station still cooks (not enforced yet)`.

- [ ] **Step 1: Write the failing tests**
  - `"a station takes a free lock once, and keeps it after a restart"`.
  - `"two stations on one project: one holds the lock, and both still cook in part A"`: both turns run.
  - `"a repository that refuses the reference still cooks in part A, and is reported as unknown"`, with one log line after three turns.
  - `"a problem with the station's ID is unknown, and no lock moves"`.
  - `"en-service reports each project's lock; a file from an older version still reads"`.
- [ ] **Step 2: Run them.** Expected: all fail, because `projectLock` does not exist.
- [ ] **Step 3: Write it** outside `runtime/src/kitchen/`. The change in `main.ts` is 10 lines at most. Reading the lock makes no GitHub API call (`git ls-remote` only).
- [ ] **Step 4: Run these tests, `test/kitchen/*.test.ts` and the size checks.** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — Every station takes its projects' lock and reports it`

## Gate A, after part A is installed everywhere

The second checks, without changing anything:

- [ ] Every known station runs part A. The owner confirms that no other computer cooks these projects.
- [ ] Each project of each station is `held` in `en-service`, with no `unknown` for 24 hours. This covers git 2.39, private repositories, and organizations' rules.
- [ ] For each project, `git ls-remote` shows exactly one `refs/brigade/station`, and its commit is the mark of the station that cooks the project.
- [ ] No workflow, protection rule or tool reacted to the reference.

Any `elsewhere` or `unknown` is resolved with the chef before part B. **Part B is not filed until this gate passes and the chef agrees.**

---

# Part B: enforce the lock and hand projects over (one release)

Tasks 4 to 7 are children of one epic. Their code ships together: enforcement without a way to take a project back would lock out replaced computers. Task 4 also turns enforcement on, and it only reaches `main` with the epic.

### Task 4: Nothing happens without the lock

**Files:**
- Create: `runtime/src/lock/guard.ts`
- Modify: `runtime/src/lock/lock.ts` (`NotHolder`), `runtime/src/lock/project-lock.ts` (`holdsSync`), `runtime/src/kitchen/main.ts`, `docs/runtime/README.md`
- Test: `runtime/test/lock/guard.test.ts`, `runtime/test/kitchen/kitchen.test.ts`

**Interfaces:**
- Consumes: `projectLock`, `Undecided`.
- Produces:
  - `class NotHolder extends Undecided` (in `lock.ts`)
  - `holdsSync(): boolean` on `projectLock`: one synchronous `git ls-remote`, limited to 20 seconds. It returns `false` on any error.
  - `guard(lock, tools: { gh: Gh; git: Git; launch: KitchenOptions["launch"] }): typeof tools`
  - `readsOnly(args: readonly string[]): boolean` for `gh` calls

The guard checks the lock on GitHub **just before each**: `gh` call that is not `readsOnly`, `git push`, and agent launch (with `holdsSync`, because `launch` is synchronous). If this station does not hold the lock, it throws `NotHolder`. The lock's own pushes use the unguarded git.

**`readsOnly` is a closed list:** `issue view|list`, `pr view|list|checks|diff`, `run view|list`; and `api` with no `-X`/`--method` other than `GET`, and no `-f`, `-F`, `--field`, `--raw-field` or `--input` (in any of their forms, including `-XPOST` and `--method=POST`). The exception is `api graphql`: it counts as a read only if its `query` field is given inline and, with comments and strings removed, no operation in it starts with `mutation`; its other fields are variables. Every other call is a write.

`main.ts` runs a project's turn only when `check()` says `held`. Otherwise, the project is skipped, and the reason is logged when it changes. Other projects go on. Agents already running are left alone. When they end, their results stay in `runs/` until the station holds the lock again.

- [ ] **Step 1: Write the failing tests**
  - `"only known reads pass without the lock"`: `assert.equal(readsOnly(args), expected)` for every `gh` call in `runtime/src`, plus `api -XPOST`, `--method=DELETE`, `api graphql` with a query then a mutation, and an unknown command (`false`). A test lists the `gh` calls in the code, and fails if a new one is not covered.
  - `"a station without the lock changes nothing"`: no `gh` write, push or launch happens, and each attempt throws `NotHolder`.
  - `"the lock is checked again before each action"`: the user moves it during the turn, before a merge, a label change, a push and a launch. None of these four happens.
  - `"a lost lock costs no try, work or question"`: a finished cook's result is kept, and neither `try:N`, `parked` nor `parked:chef` is set. Once the lock is back, the result is delivered once.
  - `"the network drops after an agent ends"`: same checks with an unreachable origin, then with the network back.
  - `"a repository that refuses the reference cooks nothing, and the log says why"`.
  - `"two stations on one project: only the holder launches agents, and the other projects of both go on"`.
- [ ] **Step 2: Run them.** Expected: all fail.
- [ ] **Step 3: Write the guard and connect it in `main.ts`.** Check each `catch` that turns an error into an answer: with `NotHolder`, it must throw again or decide nothing. The report lists them all, and how each is handled.
- [ ] **Step 4: Run these tests, all of `test/kitchen/`, `test/epic*.test.ts`, `test/kept*.test.ts`, `test/chef-approval.test.ts` and the size checks.** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — A station acts on a project only while it holds its lock`

### Task 5: Finish, then hand over

**Files:**
- Create: `runtime/src/lock/unfinished.ts`, `runtime/src/lock/request.ts`
- Modify: `runtime/src/kitchen/kitchen.ts` (one option, one line), `runtime/src/kitchen/main.ts`, `runtime/src/mise-a-jour/en-service.ts`, `docs/runtime/README.md`
- Test: `runtime/test/lock/unfinished.test.ts`, `runtime/test/lock/handover.test.ts`

**Interfaces:**
- Consumes: `moveLock`, `guard`, `projectLock`.
- Produces:
  - `type Request = { format: 1; to: Holder; leaveWork: boolean }` in `<project state>/lock-request.json`, with `readRequest(state): Request | null | { invalid: string }`, `writeRequest(state, request)` and `clearRequest(state)`
  - `type Left = "agents" | "deliveries" | "repairs" | "kept-folders" | "kept-stashes" | "uncommitted" | "unpushed" | "unreadable"`
  - `unfinished(options: { git: Git; clone: string; worktrees: string; state: string }): Promise<Left[]>`
  - `KitchenOptions.finishing?: () => boolean`
  - `EnService` gets an optional `finishing?: Record<string, Left[]>`, read in the same way as `locks`.

While a request waits, `turn()` handles finished runs and retries kept deliveries as today, then stops **before** it calls anything that launches, opens or syncs something: `if (options.finishing?.()) return;` right after `kept.retry(…)`. The guard also refuses every launch. If a result would launch another agent ("already done" does), the result is left for the next holder and counted as `agents`.

`unfinished` looks at everything that exists only on this machine:

| Code | What is left |
|---|---|
| `agents` | a run in `runs/`, running or not yet handled |
| `deliveries` | any kept delivery, even parked or waiting for a cook |
| `repairs` | a repair in progress (`repairs/*.json`) |
| `kept-folders` | a folder that a repair kept aside (`*.broken`, `*.broken-*`) |
| `kept-stashes` | a reference under `refs/brigade/autostash/` |
| `uncommitted`, `unpushed` | in a worktree: a change that git does not ignore, or a commit found on no branch on GitHub (after a fresh fetch) |
| `unreadable` | anything that cannot be checked. This is never "nothing left". |

If nothing is left, or if `leaveWork` is set and no agent is running, the station checks again and then moves the lock **from its own mark** to `to`. On `"changed"`, it clears the request, logs what happened and changes nothing else. **No file, branch, commit or ticket is deleted.**

- [ ] **Step 1: Write the failing tests**
  - In `unfinished.test.ts`: one test per code, with real repositories; a clean project (`[]`); several codes at once; and for each check that fails, `unreadable`, even if everything else is clean.
  - `"while finishing, results are published and nothing new starts"`: one cook ends and its delivery is published; no cook, pass, manager, supervisor, epic PR or sync starts.
  - `"an 'already done' result is kept for the next holder"`: no review starts, and the result is not lost.
  - `"the lock moves only when nothing is left"`, for each code, then after each is resolved.
  - `"--leave-work never moves the lock while an agent runs, and deletes nothing"`.
  - `"if the user moves the lock first, the holder changes nothing"`: `"changed"`, the request is cleared, and the user's choice stays.
  - `"a restart after the move does not move the lock again"`: the kitchen stops after `moveLock` and before `clearRequest`. After the restart, the request is cleared, and the lock does not move.
  - `"cancelling the request before the move starts the kitchen again"`.
  - `"an invalid request changes nothing, and is reported"`.
- [ ] **Step 2: Run them.** Expected: all fail.
- [ ] **Step 3: Write both modules and the two hooks.** The one in `kitchen.ts` takes two lines at most, besides the option.
- [ ] **Step 4: Run these tests, all of `test/kitchen/` and the size checks.** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — A station publishes all its work before it passes a project on`

### Task 6: The `brigade project` commands on a server

**Files:**
- Create: `runtime/src/lock/commands.ts` (an entry point in the table of `docs/runtime/README.md`)
- Modify: `runtime/paquet/construire.ts` (installs `/usr/bin/brigade`), `docs/installation-station.md`, `docs/runtime/README.md`
- Test: `runtime/test/lock/commands.test.ts`, the package's tests

**Interfaces:**
- Consumes: tasks 1 to 5.
- Produces: `runCommand(args: string[], io: { ask(question: string): Promise<string>; say(line: string): void }, stationDir: string): Promise<number>`

`/usr/bin/brigade` runs the station's own Node and code as the `brigade` account, through `sudo -u brigade` when it is started by another account. It keeps no environment variable except the terminal's, passes its arguments unchanged, and never through a shell.

| Command | What it does |
|---|---|
| `brigade project list` | for each project: its name, its lock (this station, another station, stopped, or unknown and why), and what is left if it is finishing. It also prints this station's ID. |
| `brigade project release <name> --to <station ID>` or `--stop` | asks the station to finish, then pass the project on |
| `… --leave-work` | says what would stay on this machine, and goes on only if the user types the project's name |
| `brigade project release <name> --cancel` | cancels the request if the lock has not moved yet |
| `brigade project take <name>` | reads the lock, says who holds it, and gives the warning below. It goes on only if the user types the project's name, and moves the lock **from the exact commit it showed**. |

The warning: `Only continue if the other computer is off, lost or no longer used. Work that is not yet on GitHub stays on it.` For a `stopped` lock, it only asks for confirmation. `take` never changes the project file, and refuses a project that this station does not have. A command without a terminal never confirms anything.

- [ ] **Step 1: Write the failing tests**
  - Each command, on temporary stations with real repositories.
  - A wrong name typed, an empty answer and no terminal all change nothing, and return a non-zero exit code.
  - `"take changes nothing if the lock moved after the question"`, and it shows the new holder.
  - `"a reinstalled server, with a new ID, can take its projects back"`.
  - Invalid names and IDs (`..`, `/`, spaces, options, shell characters) are refused, and no command starts.
- [ ] **Step 2: Run them.** Expected: all fail.
- [ ] **Step 3: Write the commands and add them to the package.** The package's test checks the owner, mode and content of the installed file.
- [ ] **Step 4: Run these tests, the package's tests and the import check (`fermeture-des-imports.test.ts`).** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — brigade project list, release and take`

### Task 7: The app shows who cooks, and can take a project

**Files:**
- Create: `app/src/lock-here.ts`
- Modify: `app/src/serve-here.ts`, `app/src/main.ts`, `app/src/preload.cjs`, `app/src/vue/project/stations/LocalStation.js`, `app/src/vue/project/stations/StopStation.js`, `docs/app.md`
- Test: `app/test/lock-here.test.ts`, and tests of the two screens

**Interfaces:**
- Consumes: `markOf`, `readLock`, `moveLock`, `stationId`, `writeRequest`, from the runtime the app carries (loaded as `probesOfTheRuntime` is).
- Produces:
  - `type CooksHere = { who: "here" | "other" | "stopped" | "none" | "unknown"; seen: string | null; finishing?: Left[] }`
  - `lockHere(options): { read(project: string): Promise<CooksHere>; take(project: string, seen: string | null, confirmed: boolean): Promise<CooksHere | { refus: string }>; stop(project: string): Promise<CooksHere | { refus: string }> }`

The app reads the lock with `git ls-remote` in the project's local folder, when the Stations tab opens and then every 5 minutes while it is open. It says `Cooked by this computer`, `Cooked by another computer`, `Stopped`, `Not cooked yet`, or `Its lock could not be read`. **It never says "online".**

- **Cook it on this computer:** if `who` is `other`, or if it is `stopped`, the app asks for confirmation, with the same warning as the command for `other`. It then adds the project line as today, and moves the lock from `seen`. If the lock changed in the meantime, it adds nothing and shows the new holder. If the line was added but the lock did not move, the line stays, the kitchen cooks nothing, and the app says why. If `who` is `unknown`, it changes nothing.
- **Stop cooking here:** asks the station to finish and then stop (`writeRequest(…, to: STOPPED)`), and **no longer removes the line immediately**. The app shows `Finishing: …` with what is left. Once the lock has moved, the project can be cooked again with the same button.
- The page gives only a project's name. The app takes `seen` from its own last reading, never from the page.

- [ ] **Step 1: Write the failing tests**
  - `read` for each `who`, and an unreadable lock shown as `unknown`, never `none`.
  - `take` without confirmation, with an old `seen`, or after the lock moved: nothing is written and no lock moves.
  - `"a new Mac takes back the projects of the old one"`, from start to finish, with two temporary stations. The old one, started again, launches, pushes and merges nothing.
  - `stop` keeps the line until the lock has moved, and shows each `Left` code as a sentence.
  - Screen tests: keyboard, focus kept in the confirmation, `Escape` cancels, and the text is right for each state. A message from the page cannot choose a path, a holder or a commit.
- [ ] **Step 2: Run them.** Expected: all fail.
- [ ] **Step 3: Write it** in 200 lines of `app/src` or fewer. If it does not fit, first remove unused app code in its own ticket.
- [ ] **Step 4: Run these tests, `app/test/station-truth.test.ts`, the app's size check, both type checks, and `app-windows` by hand.** Expected: all pass.
- [ ] **Step 5: Commit.** `#<n> — The app shows which computer cooks a project, and can take it over`

## Gate B, before and after the epic's merge

**Before the merge,** on two temporary stations and a throwaway project (the chef agrees before any project is created on GitHub):

- [ ] Two stations with the same project: only one cooks.
- [ ] `release --to`: the first publishes everything, then the second starts. Nothing is lost and no ticket is cooked twice.
- [ ] The first station is cut off without warning, and the second takes the project. Once it is back, the first changes nothing on GitHub.
- [ ] A security review compares the code with the spec's "Security" section, looking hardest at `readsOnly`, `holdsSync`, `/usr/bin/brigade` and the app's messages.
- [ ] Every station still meets gate A.

**After the merge:** the second checks each station and its projects, then the first deliveries and merges, and asks the chef to check the app on their Mac. **To go back,** a small pull request from the second (approved by the chef) returns to part A's behavior. The references stay: part A never needs them in order to cook.

## Left out on purpose

- The gist, `brigade join` and the shared list (steps 2 and 3 of the spec), and the phone.
- Online, version or health (#5047), and several stations per project (#5047).
- `brigade status` and `brigade logs`: a separate ticket, which can ship earlier and share `/usr/bin/brigade`. The first of the two tickets creates the file.
- Deleting the lock of a repository that no longer uses Brigade.
