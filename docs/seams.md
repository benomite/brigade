# The three services Brigade runs on: ticket store, code host and engine

Brigade runs on **three replaceable services**, each picked per project:

| Service | What it holds | Today | Later |
|---|---|---|---|
| **Ticket store** | tickets, their state, labels, comments, the chef's answers | GitHub issues | GitLab issues, Notion, Postgres… |
| **Code host** | git, pull/merge requests, CI results | GitHub | GitLab… |
| **Engine** | the LLM that runs the agents | Claude (subscription) | Codex (phase 2, #5761), Mistral Vibe… |

The engine's seam is `runtime/src/engine/` (see "The engine" below). The other two are the folders `ticket-store/` and `code-host/`, in the runtime
(`runtime/src/`) and in the app (`app/src/`, the second included). They are **the only places that call GitHub** for tickets, pull
requests and CI: `runtime/test/seams.test.ts` fails, naming the rule, when any other file calls `gh issue`, the issues GraphQL, the
labels API, `gh pr`, `gh run`, the Actions API or the checks API. The two are separate on purpose: a ticket store such as Notion or
Postgres hosts no code and no pull request.

Each seam is an interface in Brigade's words (`store.ts`, `host.ts`: ticket, rail, park, answer, delivery, check) and one adapter
(`github.ts`). The interface holds only the gestures the kitchen makes today, found by gathering the calls that were scattered; it
is not a generic API. **This page is the checklist of a second provider's adapter**: for each gesture, what it must supply. Every
text that goes out of the kitchen has its Brigade markers made inert (`inert`) and every text an agent reads comes from a trusted
author only: the adapter keeps both rules, whatever the provider.

Out of both seams, on purpose: the account (sign-in, who the kitchen acts as), the list of a user's repositories, gists, the
files of a repository (`contents`: settings, know-how), the releases and tags the app reads to update itself, and `scripts/`
(release tooling). A provider other than GitHub changes them in its own ticket.

## The ticket store (`runtime/src/ticket-store/`)

`TicketStore` in `store.ts`; GitHub's adapter `githubTicketStore(gh, repo)` in `github.ts`. A ticket is identified by its number.

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `queue()` | The turn's read: the open tickets (title, labels, author, trusted or not, `Epic: #N`, what they wait for, the captures they ask), the epic branches that exist, and who the kitchen acts as. GitHub answers the open deliveries in the same read, so `queue` also returns them | A paged list of open tickets with their labels and comments count, an author trust (`TRUSTED`: the author is the owner or a write collaborator) and "blocked by" links; the identity of the kitchen's account. The deliveries come from the code host |
| `text(ticket)`, `comments(ticket)` | What an agent may read of a ticket: title, body (withheld unless its author is trusted) and the comments of trusted authors, oldest first | Every comment with its author and that author's trust |
| `state(ticket)`, `body(ticket)` | Whether the ticket is open or closed (read before anything is lost for a ticket missing from the open list); its body | A read of one ticket by number, closed ones included |
| `latest(page?)` | The latest tickets, newest first, closed ones included, with their labels and when they were created (the closer, the split's replay) | A newest-first list of all tickets, pull requests excluded, paged by 100 |
| `labels(ticket, add, remove?)`, `ensureLabels(names)` | The rail and the park: `ready`, `parked`, `in-pass`, `try:N`… added and removed in one gesture | Labels (or an equivalent tag) that can be created when missing, and edited in one call |
| `comment(ticket, body, marker?)` | A comment of the kitchen; `marker` is the one marker the kitchen puts on its own line after the text (its question to the chef) | Add a comment to a ticket |
| `close(ticket, body, reason?)` | A ticket closed for real: closed, read back closed, then commented; a closing that fails says why on the ticket and throws | Close with a reason (`not planned` for a ticket replaced by its split), and read back the state |
| `appendToBody(ticket, lines)` | Lines added at the end of a ticket's body (`Depends on #N`) | Edit a ticket's body |
| `open(title, body, labels?)`, `openMarked(...)` | A new ticket and its number; `openMarked` keeps the closer's own mark readable | Create a ticket with labels and return its number |
| `blockers(ticket)`, `block(ticket, blocker)` | What a ticket waits for, and one more link | "Blocked by" links between tickets (or only the `Depends on #N` lines of the body, which Brigade reads too) |
| `writeNote(ticket, body, note?)` | The cook's plan: one comment of the kitchen's, posted, then edited by its id; a comment someone deleted throws with `gone` | Post a comment and return its id; edit it by id |
| `childrenOf(epic)` | The tickets whose body says `Epic: #N`, closed ones included, and whether each was dropped | A text search over ticket bodies, and the closing reason |

Also in the folder: `checked-close.ts` (the closing that reads its state back) and `kitchen-defect.ts` (a defect of the kitchen filed
on Brigade's own repository, once).

## The code host (`runtime/src/code-host/`)

`CodeHost` in `host.ts`; GitHub's adapter `githubCodeHost(gh, repo)` in `github.ts`. A delivery is a pull or merge request.

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `createBranch(name, from)` | A branch from the head of another, left as it is if it exists (an epic's branch) | Create a ref from another ref's head |
| `openPr(ticket, base, title, report?)`, `openEpicPr(...)` | The delivery of `cook/<n>-github` (or `epic/<n>`) to the base, its description the cook's report under `Closes #N` / `Part of #N`; one already open gets the new report | Open a merge request from a branch and edit its description; a description that links to its ticket |
| `prBody(pr)`, `setPrBody(pr, body)` | The report a delivery carries, and its replacement | Read and write a merge request's description |
| `merge(pr, head)`, `isMerged(pr)` | The merge, naming the head the pass judged (refused if the branch moved), its branch deleted; whether it happened | Merge with an expected head commit; read the merge state |
| `closePr(pr, reason)`, `restartPr(pr)` | A delivery closed with its reason and its branch deleted; closed and reopened to start its checks again | Close, reopen, delete the branch |
| `prSize(pr)`, `mergedPrs(base)` | The lines a delivery adds and removes; the deliveries merged on a branch with their opening and merge times | Line counts and merge history |
| `runs(commit)`, `cancelRun(run)`, `rerunFailed(run)`, `failedJobs(commit)` | The runs of a commit's checks, cancelling one, running the failed jobs again, which jobs failed | A CI run list per commit, cancel and rerun |
| `failedLogs(pr \| branch, max?, lines?)` | The last lines of each failing job: the cook has no token to read them | A failing job's log tail, or its annotations |

What is not a gesture of the interface but belongs to the folder (functions of the adapter that the kitchen calls with `gh` and the repository):
the open deliveries with their checks (`deliveriesOf`, `checksOf`: one verdict `success`, `failure`, `pending`, `none` and whether a
workflow suite is still running, plus whether the branch conflicts), the CI result of an epic branch (`ci.ts`: `resultOf`, `hasRun`,
`whatFailed`), what the base branch's last commit ran (`head-runs.ts`), the deliveries text a cook or the supervisor reads
(`remote-state.ts`), the report of a previous delivery (`previous-report.ts`) and the supervisor's reading of the base (`baseFacts`).
A second provider supplies the same facts from its own API.

## The app (`app/src/ticket-store/`, `app/src/code-host/`)

The app reads and writes the same two services through its own REST client (`board/client.ts`, the app's token) and the `gh` of the
computer. `TicketStore<T>` and `CodeHost<T>` (`store.ts`, `host.ts`) take a reader, so each caller keeps its own error words; a
listing pages through. The second's own writes (unpark, answer) use the same gestures.

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `ticket(n)`, `timeline(n)`, `comments(n, since?, page?)`, `allComments(n)`, `blockers(n)` | A ticket, its events, its comments (since a date, or all), and what blocks it | One ticket by number with title, body, author, labels, dates; its event list; its comments; its blockers |
| `open(label?)`, `closedChildren(epic)`, `activity(last)` | The open tickets (of one label), the closed children of an epic, what the kitchen did lately (latest comments, label events, tickets, closing passes) | A list of open tickets with labels, a text search on bodies and titles, a recent-events feed |
| `comment(n, body)`, `label(n, label)`, `unlabel(n, label)` | The chef's answer, a park or unpark by label | Add a comment, add and remove a label |
| `ghTicket` | The `gh` arguments the app plays on tickets: read a ticket's comments or title, reply, the card's sheet, list, reopen, relabel, open, create a label | The same gestures through the provider's command line, or REST |
| `pull(n)`, `openPulls()`, `closedPulls(since)`, `closedOnEpic(epic)` | A delivery, the open ones, the closed ones latest first, the ones closed onto an epic's branch | Merge request reads with state, dates, branches |
| `checks(ref)` | The checks and statuses of a commit | A CI result per commit |
| `branchHead(branch)`, `createBranch`, `writeFile`, `openPull`, `deleteBranch` | The settings change by delivery (`caps-duration.ts`): a branch from a commit, a file written on it, the delivery opened, the branch deleted | Ref, file and merge request writes |
| `ghPull` | The `gh` arguments of the demo: list, merge | The same through the provider |

Out of the seams in the app: `app/src/setup/init.sh`, the shell script that sets a repository up before any Brigade process runs (`gh label` to create the labels, `gh pr` to open the setup pull request; a second provider needs its own script, listed in `LEGACY` of `runtime/test/seams.test.ts`); and the second's command guard (`second/card/guard.ts`: it judges which `gh` commands a card's second may run,
a GitHub-syntax allow list a provider would replace), sign-in, repository listing, gists, file `contents` reads and the update feed.

## The engine (`runtime/src/engine/`)

`Engine` in `engine.ts`; Claude's adapter `claude` in `claude/claude.ts` (with `claude/launch.ts`, Claude Code's command line, and
`claude/token.ts`, its token). What the kitchen asks of an engine is in Brigade's words: it never writes Claude Code's flags,
settings or token. `runtime/test/engine-seam.test.ts` fails, naming the rule, when a file outside `engine/` names Claude's token
(`CLAUDE_CODE_OAUTH_TOKEN`, `BRIGADE_CLAUDE_TOKEN_FILE`, an API key) or Claude Code's command line (`--permission-mode`, `--setting-sources`,
`BRIGADE_CLAUDE_BIN`, `claude auth`…). The files that still do are listed in `LEGACY` of that test, and the list only shrinks: the
sandbox's Claude settings (`bac-a-sable/`), the station's Max login (`connexion-max/`) and the app's own `claude` calls (sign-in, first launch).

**The app's side (`app/src/engine/claude.ts`).** The second (the Second tab), the setup session and the card conversations start Claude through
it: it alone writes `--continue`, `--append-system-prompt-file`, `--settings`, `-p`, `--resume` and `--allowedTools`. The second asks in
Brigade's words: a **role** (the second's or a card's), whether it **resumes** the folder's thread, its **hooks** (the settings it keeps), and
for a card turn, its **allowed tools** and a **message** with an optional **session** to resume. `argumentsOfSecond`, `argumentsOfCard`,
`argumentsOfSetup`, `argumentsOfTurn` return the command line, `launchOfSecond` the program (`BRIGADE_CLAUDE_BIN` or `claude`) and `readTurn` the
session and the answer of a turn. Each checks the safeguards with the runtime's `missingSafeguard` first, and refuses naming the missing one.
A second provider writes its counterpart of this file; the gate's `RULES` hold the flags above.

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `startAgent(engine, binary, request)` → `engine.start` | Start an agent with its **role** (cook, pass, manager, supervisor, closer, second, conversation), its **calibration** (model and effort), the **commands it may not run** (`DENIED_COMMANDS`: `gh pr merge`, `git push`), its **sandbox** (a wrapper of its command), the **relay** that sends it through its project's network gate, its private temporary root, and its input (never on a command line). It returns the command, its arguments and its environment | A command line that reads the input on its standard input and answers as a stream; a way to name a model and an effort; a way to refuse two command lines; the credential read from its file at each launch and given to that agent only |
| `readAnswers(stream)` | The text of each turn of an agent's stream, oldest first (`final-answer.ts` then picks the answer that counts) | A stream the adapter can cut into turns, a line cut in half being skipped |
| `readQuota(stream)` | The tokens a stream spent (the `spent:<n>` label of a ticket) | A count of the tokens (or a stable unit) of each turn |
| `credentialFile(env)`, `credentialVariable`, `retainCredential(env)` | The file that holds the engine's credential, named by the station's environment: the sandbox hides it from every agent, and its value is masked wherever it would appear | A credential kept in one file readable by the service account only, and a way to hand it to the agent at launch |

**The safeguards hold through the interface, whatever the engine** (`SAFEGUARDS`, Brigade's security goal). An engine declares how it supplies
each; `missingSafeguard(engine)` names the first it cannot supply, and `startAgent` and the kitchen's launcher refuse it
(`engine X cannot supply the safeguard "isolation": …`): without its safeguards nothing is cooked.

| Safeguard | A second provider must supply |
|---|---|
| `isolation` | The agent runs inside the sandbox it is handed (`request.sandbox`), and loads no account, setting or memory of the machine beyond it |
| `network-filter` | The agent's traffic leaves through `request.relay` only: its HTTP client honours the proxy variables, and no other way out is open |
| `trusted-text` | The agent reads nothing but its input: no plugin, skill, hook, memory or outside server of the account or of the repository |

**The checklist of phase 2 (#5761, Codex) and of any other engine**: (1) write `<engine>/<engine>.ts` implementing `Engine`, with its command line
and its credential, and add it to `ENGINES` in `engine/index.ts` only when it really runs; (2) supply the three safeguards, each with its
proof in a test (`engine-seam.test.ts` shows how an engine without one is refused); (3) move what is still in `LEGACY` that the engine
must replace (the sandbox settings are a Claude Code format: the second provider writes its own); (4) the station's engine setting
(`app/src/settings-of-the-station.ts`, `ENGINES`) offers it, and the card says it, only from then on: **an engine that does not run is never offered**.

## Adding a provider

1. Write `github.ts`'s counterpart in each seam you serve (`gitlab.ts`), implementing `TicketStore` and `CodeHost`; for an engine, follow its checklist above.
2. Make a project choose it (the project's declaration, next step: today every project is GitHub's).
3. `runtime/test/seams.test.ts` already holds every other file to the interfaces: nothing outside the seams changes.
