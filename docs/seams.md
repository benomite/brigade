# The three services Brigade runs on: ticket store, code host and engine

Brigade runs on **three replaceable services**, each picked per project:

| Service | What it holds | Today | Later |
|---|---|---|---|
| **Ticket store** | tickets, their state, labels, comments, the chef's answers | GitHub issues, GitLab issues (gitlab.com) | Notion, Postgres… |
| **Code host** | git, pull/merge requests, CI results | GitHub, GitLab (gitlab.com) | Gitea… |
| **Engine** | the LLM that runs the agents | Claude (subscription), Claude (API key), model endpoint | Codex (phase 2, #5761), Mistral Vibe… |

**The core and the adapters (#5812).** The core is the code the kitchen reaches from its entry points: the interfaces (`store.ts`, `host.ts`,
`engine.ts`) and everything that is not a provider's. An adapter is the folder `<service>/<provider>/` of a service (`ticket-store/github/`,
`code-host/github/`, `engine/claude/`): it is outside the core's lines of code and has a ceiling of its own, 2,400 lines of code per provider and per
service, checked by `runtime/test/kitchen/taille-du-code-atteint.test.ts`, which fails naming the adapter, its total and its biggest files. The
registry (`code-host/registry.ts`, `engine/engines.ts`) names each adapter, and that naming is what makes the import-closure gate count it as reached.
A file outside these folders counts in the core, whoever wrote it.

The engine's seam is `runtime/src/engine/` (see "The engine" below). The other two are the folders `ticket-store/` and `code-host/`, in the runtime
(`runtime/src/`) and in the app (`app/src/`, the second included). A third folder, `app/src/account/`, holds **the account** (who the
app signs in as, the user's repositories, what the stations keep in gists, a repository as a whole). These three folders are **the only
places that call GitHub**, and nothing else in Brigade speaks it — not the setup script, not an agent's instructions, not the second's
guard — but the app's own update feed (the releases it reads to update itself, `app/src/update/`, `runtime/src/update/`) and
`scripts/` (release tooling). `runtime/test/seams.test.ts` fails, naming the rule, when any other file calls `gh issue`, the issues
GraphQL, the labels API, `gh pr`, `gh run`, the Actions API, the checks API, a file of the repository (`contents`), the sign-in, the user's
repositories, a gist, or GitHub's API host. It reads the `.md` files of `agents/`, `commands/` and the sessions' instructions too: an agent
is told the kitchen's gestures (below), never a `gh` command. The ticket store and the code host are separate on purpose: a ticket store
such as Notion or Postgres hosts no code and no pull request.

GitLab's calls are held to the same two folders: its transport is `runtime/src/code-host/gitlab/api.ts` (REST v4 on `https://gitlab.com/api/v4`, the project addressed by its path, paging by `x-next-page`, the token `GITLAB_TOKEN`), and `seams.test.ts` fails when a file outside `ticket-store/` and `code-host/` names the API or imports the transport. The kitchen builds its gestures from the project's declaration, each service from its own provider (`gestures` in `runtime/src/code-host/registry.ts`); a service declared on a provider with no adapter wired there fails at start and says which. The ticket store's GitLab adapter is `ADAPTERS.ticketStore.gitlab`, which reads the deliveries and epic branches through `code-host/reader.ts` on the declared code host. **Where the kitchen stands:** both GitLab services are wired: `TICKET_STORES` in `runtime/src/shared/providers.ts` and `ADAPTERS.codeHost` each have a GitLab entry, and a project whose tickets live elsewhere than its code is read on its tickets repository, which the projects file gives with `TICKETS=<project>`. The app, the station's token and network, and the gestures command serve GitLab too; see "GitLab, the second provider" below.

Each seam is an interface in Brigade's words (`store.ts`, `host.ts`: ticket, rail, park, answer, delivery, check) and one adapter
(`github.ts`). The interface holds only the gestures the kitchen makes today, found by gathering the calls that were scattered; it
is not a generic API. **This page is the checklist of a second provider's adapter**: for each gesture, what it must supply. Every
text that goes out of the kitchen has its Brigade markers made inert (`inert`) and every text an agent reads comes from a trusted
author only: the adapter keeps both rules, whatever the provider.

## What a project declares

A project names the two services it runs on in its `.brigade/kitchen.json`: `"ticketStore": "github"` and `"codeHost": "github"`
(`runtime/src/shared/providers.ts`). A project that declares nothing is GitHub's on both, and the setup writes both keys; `"gitlab"` is the other name, and the two keys may differ (a mixed project, below). A name no
adapter serves makes the settings unreadable, so nothing is judged or merged on a service Brigade cannot speak to. The project's
Settings show both, read-only, among the settings the kitchen applies. The kitchen picks its adapters from the declaration at each
turn (`gestures` in `runtime/src/code-host/registry.ts`); the app's gestures command takes them from `BRIGADE_TICKET_STORE` and
`BRIGADE_CODE_HOST` (`app/src/gestures/providers.ts`).

## The ticket store (`runtime/src/ticket-store/`)

`TicketStore` in `store.ts`; GitHub's adapter `githubTicketStore(gh, repo)` in `github/github.ts`. A ticket is identified by its number.

| Gesture | In Brigade's words | A second provider must supply | What GitLab supplies (`gitlab/gitlab.ts`) |
|---|---|---|---|
| `queue()` | The turn's read: the open tickets (title, labels, author, trusted or not, `Epic: #N`, what they wait for, the captures they ask), the epic branches that exist, and who the kitchen acts as. GitHub answers the open deliveries in the same read, so `queue` also returns them | A paged list of open tickets with their labels and comments count, an author trust (`TRUSTED`: the author is the owner or a write collaborator) and "blocked by" links; the identity of the kitchen's account. The deliveries come from the code host | `GET /issues?state=opened` paged; trust = author is a member at Developer (30) or above of `/members/all` (owner and inherited group members included), or the ticket is `accepted`; `user_notes_count`; `Depends on #N` for what it waits for; `/user` for the kitchen's account. The epic branches and deliveries come from the declared code host's reader (`code-host/reader.ts`) handed to the store |
| `text(ticket)`, `comments(ticket)` | What an agent may read of a ticket: title, body (withheld unless its author is trusted) and the comments of trusted authors, oldest first | Every comment with its author and that author's trust | The issue and its `/notes` (system notes skipped), each author's id checked against the writers |
| `state(ticket)`, `body(ticket)` | Whether the ticket is open or closed (read before anything is lost for a ticket missing from the open list); its body | A read of one ticket by number, closed ones included | `GET /issues/:iid` (`opened` or `closed`) |
| `latest(page?)` | The latest tickets, newest first, closed ones included, with their labels and when they were created (the closer, the split's replay) | A newest-first list of all tickets, pull requests excluded, paged by 100 | `GET /issues` newest first, 100 per page (no merge requests in it) |
| `labels(ticket, add, remove?)`, `ensureLabels(names)` | The rail and the park: `ready`, `parked`, `in-pass`, `try:N`… added and removed in one gesture | Labels (or an equivalent tag) that can be created when missing, and edited in one call | `PUT /issues/:iid` with `add_labels` and `remove_labels`; `POST /labels` creates a missing one |
| `comment(ticket, body, marker?)` | A comment of the kitchen; `marker` is the one marker the kitchen puts on its own line after the text (its question to the chef) | Add a comment to a ticket | `POST /issues/:iid/notes`; returns the note's id |
| `close(ticket, body, reason?)` | A ticket closed for real: closed, read back closed, then commented; a closing that fails says why on the ticket and throws | Close with a reason (`not planned` for a ticket replaced by its split), and read back the state | `PUT state_event=close`, read back; GitLab has no closing reason, so `not planned` adds the label `not-planned` |
| `appendToBody(ticket, lines)` | Lines added at the end of a ticket's body (`Depends on #N`) | Edit a ticket's body | `PUT description` |
| `open(title, body, labels?)`, `openMarked(...)` | A new ticket and its number; `openMarked` keeps the closer's own mark readable | Create a ticket with labels and return its number | `POST /issues` with `labels`; the number is the `iid` |
| `blockers(ticket)`, `block(ticket, blocker)` | What a ticket waits for, and one more link | "Blocked by" links between tickets (or only the `Depends on #N` lines of the body, which Brigade reads too) | No "blocked by" links on the free tier: `blockers` reads the `Depends on #N` lines of the body, `block` appends one (once) |
| `writeNote(ticket, body, note?)` | The cook's plan: one comment of the kitchen's, posted, then edited by its id; a comment someone deleted throws with `gone` | Post a comment and return its id; edit it by id | `POST` then `PUT /issues/:iid/notes/:id`; a 404 throws with `gone` |
| `childrenOf(epic)` | The tickets whose body says `Epic: #N`, closed ones included, and whether each was dropped | A text search over ticket bodies, and the closing reason | `GET /issues?state=all&search=Epic: #N&in=description`, kept when a line says `Epic: #N`; `dropped` when it carries `not-planned` |

Also in the folder: `checked-close.ts` (the closing that reads its state back) and `github/kitchen-defect.ts` (a defect of the kitchen filed
on Brigade's own repository, once; the pass's own one is reopened when its failure comes back on a station that runs its fix, #6275).

## The code host (`runtime/src/code-host/`)

`CodeHost` in `host.ts`; GitHub's adapter `githubCodeHost(gh, repo)` in `github/github.ts`, GitLab's `gitlabCodeHost(gl, repo, ticketsAt?)` in `gitlab.ts` (its delivery half in `gitlab.ts`, its CI half in `gitlab-ci.ts` and `gitlab-checks.ts`). A delivery is a pull or merge request.

| Gesture | In Brigade's words | A second provider must supply | GitLab supplies |
|---|---|---|---|
| `createBranch(name, from)` | A branch from the head of another, left as it is if it exists (an epic's branch) | Create a ref from another ref's head | `POST /repository/branches` (`branch`, `ref`); "already exists" is no failure |
| `openPr(ticket, base, title, report?)`, `openEpicPr(...)` | The delivery of `cook/<n>` (or `epic/<n>`) to the base, its description the cook's report under `Closes #N` / `Part of #N`; one already open gets the new report | Open a merge request from a branch and edit its description; a description that links to its ticket | `POST /merge_requests` (`remove_source_branch`); one already open (409) is found by `source_branch` and its `description` edited with `PUT`, then read back. `Closes #N` / `Part of #N` on the same project; the ticket's full URL (`ticketsAt`) when the tickets are elsewhere |
| `link(pr)` | Where a person reads the delivery (its URL); the kitchen puts it in the comment that closes the ticket when tickets and code live with different providers (`runtime/src/repositories/delivery-closing.ts`: `Closes #N` closes nothing across providers, so the kitchen closes through the ticket store after the merge; `Part of #N` and an epic's child are left as on one provider) | The merge request's address | `web_url` of `GET /merge_requests/:iid`; GitHub: `https://github.com/<repo>/pull/<n>` |
| `prBody(pr)`, `setPrBody(pr, body)` | The report a delivery carries, and its replacement | Read and write a merge request's description | `GET` / `PUT /merge_requests/:iid` (`description`) |
| `merge(pr, head)`, `isMerged(pr)` | The merge, naming the head the pass judged (refused if the branch moved), its branch deleted; whether it happened | Merge with an expected head commit; read the merge state | `PUT /merge_requests/:iid/merge` with `sha` (409 when the branch moved: it throws, as `gh` does) and `should_remove_source_branch`; `state` of `GET /merge_requests/:iid` |
| `closePr(pr, reason)`, `restartPr(pr)` | A delivery closed with its reason and its branch deleted; closed and reopened to start its checks again | Close, reopen, delete the branch | a note, `state_event=close`, `DELETE /repository/branches/:branch`; `restartPr` is `POST /merge_requests/:iid/pipelines` (closing and reopening does not start the checks again) |
| `prSize(pr)`, `mergedPrs(base)` | The lines a delivery adds and removes; the deliveries merged on a branch with their opening and merge times | Line counts and merge history | the `+` / `-` lines of `GET /merge_requests/:iid/diffs`; `GET /merge_requests?state=merged` and `closed` on `target_branch` |
| `runs(commit)`, `cancelRun(run)`, `rerunFailed(run)`, `failedJobs(commit)` | The runs of a commit's checks, cancelling one, running the failed jobs again, which jobs failed | A CI run list per commit, cancel and rerun | pipelines: see "What GitLab supplies for the CI half" below |
| `failedLogs(pr \| branch)` | Every failing job, its steps and its whole log, which the kitchen writes beside the cook's folder (`ci/ci-logs.ts`): the cook has no token to read them | A failing job's whole log, or its annotations | a job's trace: see the same table |

What is not a gesture of the interface but belongs to the folder (functions of the adapter that the kitchen calls with `gh` and the repository):
the open deliveries with their checks (`deliveriesOf`, `checksOf`: one verdict `success`, `failure`, `pending`, `none` and whether a
workflow suite is still running, plus whether the branch conflicts), the CI result of an epic branch (`github/ci.ts`: `resultOf`, `hasRun`,
`whatFailed`), what the base branch's last commit ran (`head-runs.ts`), the deliveries text a cook or the supervisor reads
(`github/remote-state.ts`), the report of a previous delivery (`github/previous-report.ts`) and the supervisor's reading of the base (`baseFacts`).
GitLab's `gitlab/gitlab.ts` supplies `deliveriesOf`/`openDeliveries` (the open merge requests of the kitchen's branches in the project, with `has_conflicts`; their checks are read as below), `pullsText` (writers' merge requests only, by the project's members) and `previousReport`. A second provider supplies the same facts from its own API.

**What GitLab supplies for the CI half** (`code-host/gitlab/gitlab.ts`, `ci.ts`, `checks.ts`; gitlab.com REST v4, the project addressed by its path; a run is a pipeline, a job is a pipeline job; the newest pipeline of each source — push, merge request, schedule — is the verdict, as the latest run of each workflow is GitHub's):

| Gesture or function | GitLab's reading |
|---|---|
| `runs(commit)` | `GET /pipelines?sha=`: each pipeline is a run (`name` its name or `pipeline #id`, `event` its source; `running` and `canceling` are `in_progress`, the other unfinished ones `queued`; `failed` is `failure`, `canceled` `cancelled`, `manual` counts as `success`) |
| `cancelRun(run)`, `rerunFailed(run)` | `POST /pipelines/:id/cancel`, `POST /pipelines/:id/retry` (retries the failed jobs, in the same pipeline); a cancel that fails is no error |
| `failedJobs(commit)` | `GET /pipelines/:id/jobs?scope[]=failed` of each failed pipeline; a job with `allow_failure` is no failure |
| `failedLogs(delivery \| branch)` | the commit is the merge request's `sha`, or the branch's head; every failed job's `GET /jobs/:id/trace` (plain text), whole, cleaned of colours and section markers; a branch's pipelines must all be over; a trace that cannot be read says so |
| `checksOf` | `success`, `failure` (`failed` or `canceled`, with the failing jobs' names), `pending` (a pipeline created, pending, running… and the suite flag), `none` (no pipeline, or only `skipped` ones: a project without `.gitlab-ci.yml`) |
| `ci.ts`: `resultOf`, `hasRun`, `whatFailed` | `GET /pipelines?ref=&sha=`: green, red with its failed jobs, or waiting (none yet, or one running); `whatFailed` tells each job with its trace's last lines |
| `head-runs.ts`, `baseFacts` | the last finished pipeline of each source on the base, the last commit (`/repository/commits`) and its pipelines; a commit with none is explained by `.gitlab-ci.yml` missing on the base (`/repository/files/.gitlab-ci.yml`, a 404) |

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

**GitLab** (`app/src/code-host/gitlab.ts`) serves the same `CodeHost` on gitlab.com (REST v4; the client `gitlabClient` sets the token of the computer's `glab`, or `GITLAB_TOKEN`, in `PRIVATE-TOKEN`): a merge request is a
delivery (read with Brigade's words: `number`, `html_url` = `…/-/merge_requests/<n>`, `head.ref`, `merged_at`), a commit's latest pipeline is its checks
(one check run: success, failure, or not finished; no pipeline, no check), and the settings change opens a merge request (branch, file, merge request;
the file's `sha` is the commit that last changed it). `gitlabLinks` gives the links to a delivery, a commit and a pipeline. A project says it runs on GitLab with `"codeHost": "gitlab"` in its
`.brigade/kitchen.json` (`codeHostOfFolder`); `main.ts` then hands that host to the board read (`host`), to the green of main (`hoteDe`), to the Settings' reading of the project's files and to the settings change (`hote` of `proposeTheFile`). The app's gestures command (`gestures/providers.ts`) takes GitLab's adapters through the seams' own provider modules (`ticket-store/provider.ts`, `code-host/provider.ts`), from `BRIGADE_TICKET_STORE` and `BRIGADE_CODE_HOST`.

The file of a repository is a gesture of the code host too: `file(path, ref?)` (`contents`: the settings, the know-how, a design review), a
folder listing included; the settings screen reads the kitchen's own files through the same gesture (`githubHost(...).file`).

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `find(query, all?)`, `create(title, body, labels)`, `setState(ticket, state)` | The tickets that match a text, a new ticket, a ticket closed or reopened | A text search on tickets, a create, a state change |
| `ensureLabel(name, color, description)`, `labels()`, `renameLabel(from, to)` | The catalogue of labels the rail needs, put in place by the setup | List, create (a label that exists keeps its colour and gets its description corrected), rename |
| `findPulls(query, all?)`, `setPullState(delivery, state)`, `repository()` | The deliveries that match a text, one closed or reopened, the repository's name, base branch and what the account may do | Merge request search and state change; a repository read |

## GitLab, the second provider (gitlab.com)

GitLab is the second provider of both seams: issues are the ticket store, merge requests and pipelines are the code host. What each gesture
becomes is in the "GitLab supplies" columns above; this section is what is specific to GitLab as a whole. The words stay Brigade's: a merge
request is a *delivery*, a pipeline is a *run*.

**What replaces what the free tier lacks.** The free tier of gitlab.com has no "blocked by" link between issues, no closing reason and no
parent/child epics. Brigade does not ask for them:

| GitHub has | On GitLab (free tier) |
|---|---|
| Issue dependencies | `Depends on #N` lines in the body: the ticket waits for those still open (`blockers` reads them, `block` appends one). **These lines are the blockers**: write them in the ticket's body, one per line |
| A closing reason (`not planned`) | The label `not-planned`, added on closing: a ticket that carries it is a dropped child, as `not planned` is on GitHub |
| Sub-issues of an epic | `Epic: #N` in the child's body, found by a text search |
| A run per workflow | The newest pipeline of each source (push, merge request, schedule) is the verdict; a project with no `.gitlab-ci.yml` has no checks (`none`) |
| `Closes #N` closing the issue at the merge | The same, on one project; see "Mixed projects" |

**Its trust rule.** The kitchen trusts the text of the project's **owner and its members at Developer (30) and above**, inherited group
members included (`GET /members/all`): the same people as GitHub's `OWNER`, `MEMBER` and `COLLABORATOR`. A Guest or a Reporter, or anyone who
only sees the project, is a stranger; their issue waits for the `accepted` label, which counts only when a Developer or above added it. See
[`trusted-authors.md`](trusted-authors.md).

**Mixed projects.** A project's two services are declared apart (`"ticketStore"`, `"codeHost"`), so its tickets may live on one provider and
its code on the other, in either direction. The delivery then cannot close the ticket by itself (`Closes #N` closes nothing across
providers) and carries the ticket's full address instead (`ticketsAt`). **The kitchen closes the ticket**, after the merge, through the ticket
store, with a comment that links the delivery (`runtime/src/repositories/delivery-closing.ts`; a delivery that says `Part of #N`, and an epic's child, are
handled as on one provider). A mixed project's tickets' project is a second repository (`ticketsDepot` in the projects file,
`--tickets-repository` of the setup), with its own sign-in.

**What it needs on the machine.** The station holds one secret for it, `GITLAB_TOKEN`, the token of the chef's `glab`, given by the app and
never to an agent. The cooks' network opens `gitlab.com` (API, git and jobs' logs; its object storage stays shut) only for a project that
uses GitLab for one of its services, from the project's declaration; GitHub stays open to every project, for the runtime's plugin and releases.
The setup of a GitLab project is a setup merge request and its labels, made through the gestures like any gesture.

**Not served yet: a self-hosted GitLab.** Every call goes to `https://gitlab.com/api/v4` and the network opens `gitlab.com` only. A project
on a GitLab of your own (or any other host) cannot be declared; add-project reads gitlab.com addresses only. Serving one means a host
per project, in the transport, the network rules and the app's sign-in.

## The account (`app/src/account/`)

Who the app acts as, and what is not a ticket or a delivery: `connection-github.ts` (the sign-in button: a code to type on the provider's
page), `git-sign-in.ts` (the sign-in lent to this computer's git), `board/token-gh.ts`, `board/client.ts` and `call-by-gh.ts` (the token and the REST client every
gesture above is written through), `local-copy.ts` (cloning a project), `projects/github.ts` (the repositories of the user), `stations/github.ts`,
`shared-list/transport-gh.ts`, `shared-list/transport-phone.ts`, `phone-connected.ts` and `read-github-phone.ts` (what the stations and the phone keep in
gists), `demo/demo.ts` (the demo repository). A second provider supplies: a sign-in that gives a token, the list of the user's repositories, a
private store of small documents per user (gists today), a clone address, and a repository created and deleted.

## The gestures command (`app/src/gestures/`)

An agent, a person's session and the setup script do not run a provider's command line: they run **one command that speaks Brigade's
words** and plays them through the two seams above (`gestures.ts`; `node gestures.ts <owner>/<repo> <family> <verb> …`, `.` for the repository
of the current folder).

| Family | Gestures |
|---|---|
| `ticket` | `read <n>`, `list [--label L] [--search Q] [--all]`, `comment <n> --body T`, `label <n> [--add L]… [--remove L]…`, `open --title T --body B [--label L]…`, `close <n>`, `reopen <n>`, `ensure-labels <catalogue.tsv>` |
| `delivery` | `read <n>` (with its checks), `list [--search Q] [--all]`, `open --head H --base B --title T --body B` (one already open from the branch is the answer), `comment <n> --body T`, `close <n>`, `reopen <n>` |
| `account` | `status` (who is signed in), `repository` (its name, base branch, whether the account can write) |

Its one line says what was read or done, or why nothing was; the exit code says which (0 done, 1 refused by the provider, 2 not formed). The
second's start-of-session hook gives the exact command (`context.ts`, `hook-of-gestures.ts`), the card's second reads it in its own context,
the setup script is given it (`--node`, `--gestures`) and the plugin's commands (`commands/*.md`) run it from `${CLAUDE_PLUGIN_ROOT}`. **The
second's guard judges these gestures, not a provider's syntax** (`second/card/guard.ts`): a card's second may read anything, and write only
`ticket comment|label|close|reopen` and `delivery comment|close|reopen` on its own card, on its own repository; any `gh` is refused with the
gestures command in the reason.

## The engine (`runtime/src/engine/`)

`Engine` in `engine.ts`; Claude's adapter `claude` in `claude/claude.ts` (with `claude/launch.ts`, Claude Code's command line, and
`claude/token.ts`, its token); the engine "Claude (API key)" is `claude-api/claude-api.ts`: the same command line and safeguards (it reuses `claude/launch.ts`), another credential — an Anthropic API key in the file named by `BRIGADE_ANTHROPIC_API_KEY_FILE` (readable by the service account only, read again at each launch), handed to the agent as `ANTHROPIC_API_KEY` in its environment, never on a command line, masked, its file hidden by the sandbox; the subscription token never reaches it, nor the key a subscription agent. Codex's adapter `codex` in `codex/codex.ts` (with `codex/launch.ts`, the Codex CLI's command line, and
`codex/credential.ts`, its credential), in `ENGINES`. What the kitchen asks of an engine is in Brigade's words: it never writes Claude Code's flags,
settings or token. `runtime/test/engine-seam.test.ts` fails, naming the rule, when a file outside `engine/` names Claude's token
(`CLAUDE_CODE_OAUTH_TOKEN`, `BRIGADE_CLAUDE_TOKEN_FILE`, an API key) or Claude Code's command line (`--permission-mode`, `--setting-sources`,
`BRIGADE_CLAUDE_BIN`, `claude auth`…). The files that still do are listed in `LEGACY` of that test, and the list only shrinks: the
sandbox's Claude settings (`sandbox/`), the station's Max login (`max-connection/`) and the app's own `claude` calls (sign-in, first launch).

**The switch (`engine/switch.ts`, #5860).** Every agent (cook, pass, manager, supervisor) starts on the station's `engine`, read at each launch
from its settings file (`BRIGADE_STATION_SETTINGS`; `engine` and `fallbackEngine`, one of the app's `ENGINES`, the second different from the first).
An engine says, in `quotaEnd(stream)`, when the quota its stream ran into is renewed; a run that ended on it marks its engine used up until then
(`<station>/kitchen/engine-quota.json`), and the next agents start on the fallback until that moment, then on the engine again by themselves. With no
fallback nothing starts and the launch says why. Each run's `meta.json` names its `engine`; the station's `en-service` file carries
`engine: { id, fallback, until }` for the app.

**The engines a project allows (#6561).** A project's `.brigade/kitchen.json` may name `"engines": ["<engine id>"]`, ids of `ENGINES`
(`engine/engines.ts`); without the key any engine may read its code. `choose(allowed)` then picks, among the station's main and fallback engines,
only the allowed ones, so a project that allows the fallback alone is cooked on it, and the other projects keep the station's choice. Every
role's launch (`launcherOf`: cook, pass, manager, supervisor; the closer's work is a cook's) goes through that choice and never starts a forbidden
engine. With no allowed engine, or every allowed one out of quota, or an `engines` value that is not a list of known ids, the project's agents
wait and the station's `en-service` says why for that project (`enginesWait`), naming the allowed engines.

**The app's side (`app/src/engine/claude.ts`).** The second (the Second tab), the setup session and the card conversations start Claude through
it: it alone writes `--continue`, `--append-system-prompt-file`, `--settings`, `-p`, `--resume` and `--allowedTools`. The second asks in
Brigade's words: a **role** (the second's or a card's), whether it **resumes** the folder's thread, its **hooks** (the settings it keeps), and
for a card turn, its **allowed tools** and a **message** with an optional **session** to resume. `argumentsOfSecond`, `argumentsOfCard`,
`argumentsOfSetup`, `argumentsOfTurn` return the command line, `launchOfSecond` the program (`BRIGADE_CLAUDE_BIN` or `claude`) and `readTurn` the
session and the answer of a turn. Each checks the safeguards with the runtime's `missingSafeguard` first, and refuses naming the missing one.
`app/src/engine/codex.ts` is Codex's counterpart, with the same gestures (`codex`, or `BRIGADE_CODEX_BIN`; the role is `model_instructions_file`, the hooks a `-c hooks=…`, a turn `exec [resume <session>] --json`), and `app/src/engine/index.ts` picks the one the station's settings name (`engine`), at each launch. The gate's `RULES` hold the flags of both.

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `startAgent(engine, binary, request)` → `engine.start` | Start an agent with its **role** (cook, pass, manager, supervisor, closer, second, conversation), its **calibration** (model and effort), the **commands it may not run** (`DENIED_COMMANDS`: `gh pr merge`, `git push`), its **sandbox** (a wrapper of its command), the **relay** that sends it through its project's network gate, its private temporary root, and its input (never on a command line). It returns the command, its arguments and its environment | A command line that reads the input on its standard input and answers as a stream; a way to name a model and an effort; a way to refuse two command lines; the credential read from its file at each launch and given to that agent only |
| `readAnswers(stream)` | The text of each turn of an agent's stream, oldest first (`kitchen/final-answer.ts` then picks the answer that counts) | A stream the adapter can cut into turns, a line cut in half being skipped |
| `readQuota(stream)` | The tokens a stream spent (the `spent:<n>` label of a ticket) | A count of the tokens (or a stable unit) of each turn |
| `readQuotaEnd(stream, now?)` | The **quota-exhausted gesture**: when the quota that the stream says used up ends (ms since the epoch), or null when it does not say it, or not when. Claude reads a rejected `rate_limit_event` or its "usage limit reached\|<seconds>" result; Codex reads the date or the wait of its "usage limit" error | A stream that says when the quota comes back (a date, or a wait from `now`) |
| `credentialFile(env)`, `credentialVariable`, `retainCredential(env)` | The file that holds the engine's credential, named by the station's environment: the sandbox hides it from every agent, and its value is masked wherever it would appear | A credential kept in one file readable by the service account only, and a way to hand it to the agent at launch |

**The safeguards hold through the interface, whatever the engine** (`SAFEGUARDS`, Brigade's security goal). An engine declares how it supplies
each; `missingSafeguard(engine)` names the first it cannot supply, and `startAgent` and the kitchen's launcher refuse it
(`engine X cannot supply the safeguard "isolation": …`): without its safeguards nothing is cooked.

| Safeguard | A second provider must supply |
|---|---|
| `isolation` | The agent runs inside the sandbox it is handed (`request.sandbox`), and loads no account, setting or memory of the machine beyond it |
| `network-filter` | The agent's traffic leaves through `request.relay` only: its HTTP client honours the proxy variables, and no other way out is open |
| `trusted-text` | The agent reads nothing but its input: no plugin, skill, hook, memory or outside server of the account or of the repository |

**How Codex supplies them** (`CODEX_SAFEGUARDS` in `codex/codex.ts`; the sandbox's settings are Claude Code's format, so Codex writes its own equivalent in `codex/launch.ts`, not in `bac-a-sable/`, and `LEGACY` does not grow):
- `isolation`: the command is wrapped by `request.sandbox`, the enclosure of the station's platform (the `bwrap` partition on Linux, a Seatbelt profile on macOS: `seatbeltEnvelope` of `worktree-setup/command.ts`, the one the worktree setup runs in, the same reads and writes as Claude Code's sandbox there plus the station's temporary folder, no network but the project's door); Codex's own sandbox stays open (`danger-full-access`), since the enclosure decides what it reads and writes and macOS refuses a Seatbelt inside another; its `CODEX_HOME` is a private folder under the agent's temporary root: no `config.toml`, login, memory or `AGENTS.md` of the account is there.
- `network-filter`: the relay variables are in its environment and no key of another account (`OPENAI_API_KEY`) is; nothing opens its sandbox's network.
- `trusted-text`: `-c` overrides read no byte of the repository's `AGENTS.md` (`project_doc_max_bytes=0`) and switch off MCP servers, hooks, plugins, memories, history and skills (`skills.bundled.enabled=false`, `skills.include_instructions=false`: none of the repository, the machine or Codex itself); the input comes on its standard input.
- A station's setup that cannot supply one is told by `codexFor({ version, enclosure })`: a Codex CLI older than `MINIMUM_VERSION` or silent on `--version` lacks `network-filter` and `trusted-text`; no enclosure to enter (no `bwrap` partition, no Seatbelt, or a platform with neither) lacks `isolation`. No safeguard reads the platform's name. `missingSafeguard` then names it and the kitchen launches nothing. The real launch does this itself (`launcherOf`, through `engineOf` of `engine/index.ts`): it runs `codex --version` and tries the enclosure, then refuses with `no agent launched: <the missingSafeguard words>`.
- The `-c` keys (`project_doc_max_bytes`, `mcp_servers`, `features.codex_hooks`, `features.plugins`, `features.memories`, `history.persistence`, `skills.bundled.enabled`, `skills.include_instructions`) are those of Codex's published `codex-rs/core/config.schema.json` (github.com/openai/codex).  `MINIMUM_VERSION` itself is not tied to a release note: check it on a real station.

**The model endpoint (`endpoint/endpoint.ts`, #6562).** The engine `endpoint` ("Model endpoint") runs the agent through the Codex CLI (same command line, binary and `codexSafeguards`, so it supplies the three safeguards on the same conditions as Codex) with a custom model provider pointed at an OpenAI-compatible API (`wire_api="responses"`), remote or served on the station; Brigade names no provider. It is declared in the station's settings file (`BRIGADE_STATION_SETTINGS`), read again at each launch: `"endpoint": { "baseUrl": "https://…/v1", "model": "<name>", "keyFile": "<path>" }`, `keyFile` optional (the path of a file that holds the key, never the key). The key is handed to that agent only, as `BRIGADE_ENDPOINT_API_KEY`, never on a command line, masked, its file hidden by the sandbox; the ChatGPT sign-in and the account's keys never reach it. A missing or invalid `baseUrl`, `model` or `keyFile` makes `startAgent` refuse, naming what is missing. When `engine` or `fallbackEngine` is `endpoint`, the kitchen publishes the endpoint's host (and port) in the project's `network.json` (`engineHosts`) and the relay opens that host only, never its subdomains; an endpoint on the station itself (`localhost`, an address) opens nothing, the agent reaches it directly. Quota and answers are read as Codex's, so the switch falls back or waits. Its launch names its model, so the cook's engine label is `engine:endpoint:<model>` (cut to GitHub's 50 characters), which the ticket's card and sheet show. The app declares it from the Stations tab, after trying it, the key in a file of its own ([`app.md`](app.md), "Stations", #6734). Proofs: `runtime/test/engine-endpoint.test.ts`, `runtime/test/kitchen/restricted-demo-project.test.ts`.

**How to cook on Codex** (a newcomer whose only engine is Codex; the guides are `installation-station.md` and `installation.md`, "Cooking on Codex"):
1. Install the Codex CLI where the station's account finds it (`codex`, or `BRIGADE_CODEX_BIN`), and name Codex as the station's engine (`engine` in the settings file, `BRIGADE_STATION_SETTINGS`).
2. Sign in to a ChatGPT subscription: on a server, run the installer with `BRIGADE_STATION_CODEX=1` (it runs `codex/connect-cli.ts` **instead of** the Max connection and installs no `claude`; it writes `/etc/brigade/codex.env`, which the unit loads, so that `BRIGADE_CODEX_CREDENTIAL_FILE` points to the sign-in, and the engine setting when none exists); in the app, `codex login`.
3. Nothing in the setup then asks for Claude: the installer, the app's prerequisites (`app/src/prerequisites.ts` lists Codex in Claude's place when the station's engine is Codex) and the first-launch check (`first-launch.ts`, which names the engine in its message) read the station's engine. `runtime/test/newcomer-codex.test.ts` proves it end to end with a fake `codex` and no `claude` on the machine: setup, a cook, the pass and the delivery.
4. Codex cooks only where it supplies its three safeguards (above): on a Linux or a macOS station, in the enclosure of its platform.

**The checklist of phase 2 (#5761, Codex) and of any other engine**: (1) write `<engine>/<engine>.ts` implementing `Engine`, with its command line
and its credential, and add it to `ENGINES` in `engine/engines.ts` only when it really runs; (2) supply the three safeguards, each with its
proof in a test (`engine-seam.test.ts` shows how an engine without one is refused); (3) move what is still in `LEGACY` that the engine
must replace (the sandbox settings are a Claude Code format: the second provider writes its own); (4) the station's engine setting
(`app/src/settings-of-the-station.ts`, `ENGINES`) offers it, and the card says it, only from then on: **an engine that does not run is never offered**.

## Adding a provider

1. Write the counterpart of the `github/` folder in each seam you serve (`gitlab/`, with `gitlab/gitlab.ts`), implementing `TicketStore` and `CodeHost`; for an engine, follow its checklist above. Count its lines against the adapter's own ceiling.
2. Name it in `runtime/src/shared/providers.ts` (`TICKET_STORES`, `CODE_HOSTS`), add it to the two factories (`gestures` in `runtime/src/code-host/registry.ts`, `app/src/gestures/providers.ts`): a project then declares it in its `.brigade/kitchen.json`. The account's gestures (sign-in, repositories, the store of small documents) are its counterpart in `app/src/account/`.
3. `runtime/test/seams.test.ts` already holds every other file, and every agent's instructions, to the interfaces: nothing outside the seams changes.
4. What GitLab took beyond those three steps, which a next provider will take too: a **transport** for the kitchen (`runtime/src/code-host/gitlab/api.ts`) and one for the app's client; a **token** the station keeps as its own secret and never gives an agent (`GITLAB_TOKEN`); **git credentials** for the host, so the computer's git can clone and push; a **network rule** opened only for the projects that declare the provider (`runtime/src/sandbox/network.ts`); the app's **sign-in** and its list of repositories (`app/src/account/`, `connection-gitlab.ts`, `repositories-gitlab.ts`); the add-project screen's switch; the **setup** (labels, setup merge request) through the gestures; a **trust rule** written for the provider's roles; a **substitute** for each thing its free tier lacks (the table above); and the **closing** of a ticket whose code lives elsewhere. Each has its test, and `seams.test.ts` holds every file outside the seams to the interfaces.
