# The two services Brigade runs on: ticket store and code host

Brigade runs on **three replaceable services**, each picked per project:

| Service | What it holds | Today | Later |
|---|---|---|---|
| **Ticket store** | tickets, their state, labels, comments, the chef's answers | GitHub issues | GitLab issues, Notion, Postgres… |
| **Code host** | git, pull/merge requests, CI results | GitHub | GitLab… |
| **Engine** | the LLM that cooks | Claude, Codex | Mistral Vibe… |

The engine's seam is `runtime/src/moteur/`. The other two are the folders `ticket-store/` and `code-host/`, in the runtime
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

## Adding a provider

1. Write `github.ts`'s counterpart in each seam you serve (`gitlab.ts`), implementing `TicketStore` and `CodeHost`.
2. Make a project choose it (the project's declaration, next step: today every project is GitHub's).
3. `runtime/test/seams.test.ts` already holds every other file to the interfaces: nothing outside the seams changes.
