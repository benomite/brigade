# The three services Brigade runs on: ticket store, code host and engine

Brigade runs on **three replaceable services**, each picked per project:

| Service | What it holds | Today | Later |
|---|---|---|---|
| **Ticket store** | tickets, their state, labels, comments, the chef's answers | GitHub issues | GitLab issues, Notion, Postgres… |
| **Code host** | git, pull/merge requests, CI results | GitHub | GitLab… |
| **Engine** | the LLM that runs the agents | Claude (subscription), Claude (API key) | Codex (phase 2, #5761), Mistral Vibe… |

**The core and the adapters (#5812).** The core is the code the kitchen reaches from its entry points: the interfaces (`store.ts`, `host.ts`,
`engine.ts`) and everything that is not a provider's. An adapter is the folder `<service>/<provider>/` of a service (`ticket-store/github/`,
`code-host/github/`, `engine/claude/`): it is outside the core's 15,380 lines of code and has a ceiling of its own, 2,400 lines of code per provider and per
service, checked by `runtime/test/kitchen/taille-du-code-atteint.test.ts`, which fails naming the adapter, its total and its biggest files. The
registry (`kitchen/github.ts`, `engine/index.ts`) names each adapter, and that naming is what makes the import-closure gate count it as reached.
A file outside these folders counts in the core, whoever wrote it.

The engine's seam is `runtime/src/engine/` (see "The engine" below). The other two are the folders `ticket-store/` and `code-host/`, in the runtime
(`runtime/src/`) and in the app (`app/src/`, the second included). A third folder, `app/src/account/`, holds **the account** (who the
app signs in as, the user's repositories, what the stations keep in gists, a repository as a whole). These three folders are **the only
places that call GitHub**, and nothing else in Brigade speaks it — not the setup script, not an agent's instructions, not the second's
guard — but the app's own update feed (the releases it reads to update itself, `app/src/update/`, `runtime/src/mise-a-jour/`) and
`scripts/` (release tooling). `runtime/test/seams.test.ts` fails, naming the rule, when any other file calls `gh issue`, the issues
GraphQL, the labels API, `gh pr`, `gh run`, the Actions API, the checks API, a file of the repository (`contents`), the sign-in, the user's
repositories, a gist, or GitHub's API host. It reads the `.md` files of `agents/`, `commands/` and the sessions' instructions too: an agent
is told the kitchen's gestures (below), never a `gh` command. The ticket store and the code host are separate on purpose: a ticket store
such as Notion or Postgres hosts no code and no pull request.

Each seam is an interface in Brigade's words (`store.ts`, `host.ts`: ticket, rail, park, answer, delivery, check) and one adapter
(`github.ts`). The interface holds only the gestures the kitchen makes today, found by gathering the calls that were scattered; it
is not a generic API. **This page is the checklist of a second provider's adapter**: for each gesture, what it must supply. Every
text that goes out of the kitchen has its Brigade markers made inert (`inert`) and every text an agent reads comes from a trusted
author only: the adapter keeps both rules, whatever the provider.

## What a project declares

A project names the two services it runs on in its `.brigade/kitchen.json`: `"ticketStore": "github"` and `"codeHost": "github"`
(`runtime/src/shared/providers.ts`). A project that declares nothing is GitHub's on both, and the setup writes both keys. A name no
adapter serves makes the settings unreadable, so nothing is judged or merged on a service Brigade cannot speak to. The project's
Settings show both, read-only, among the settings the kitchen applies. The kitchen picks its adapters from the declaration at each
turn (`gestures` in `runtime/src/kitchen/github.ts`); the app's gestures command takes them from `BRIGADE_TICKET_STORE` and
`BRIGADE_CODE_HOST` (`app/src/gestures/providers.ts`).

## The ticket store (`runtime/src/ticket-store/`)

`TicketStore` in `store.ts`; GitHub's adapter `githubTicketStore(gh, repo)` in `github/github.ts`. A ticket is identified by its number.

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

Also in the folder: `checked-close.ts` (the closing that reads its state back) and `github/kitchen-defect.ts` (a defect of the kitchen filed
on Brigade's own repository, once).

## The code host (`runtime/src/code-host/`)

`CodeHost` in `host.ts`; GitHub's adapter `githubCodeHost(gh, repo)` in `github/github.ts`. A delivery is a pull or merge request.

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
workflow suite is still running, plus whether the branch conflicts), the CI result of an epic branch (`github/ci.ts`: `resultOf`, `hasRun`,
`whatFailed`), what the base branch's last commit ran (`head-runs.ts`), the deliveries text a cook or the supervisor reads
(`github/remote-state.ts`), the report of a previous delivery (`github/previous-report.ts`) and the supervisor's reading of the base (`baseFacts`).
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

The file of a repository is a gesture of the code host too: `file(path, ref?)` (`contents`: the settings, the know-how, a design review), a
folder listing included; the settings screen reads the kitchen's own files through the same gesture (`githubHost(...).file`).

| Gesture | In Brigade's words | A second provider must supply |
|---|---|---|
| `find(query, all?)`, `create(title, body, labels)`, `setState(ticket, state)` | The tickets that match a text, a new ticket, a ticket closed or reopened | A text search on tickets, a create, a state change |
| `ensureLabel(name, color, description)`, `labels()`, `renameLabel(from, to)` | The catalogue of labels the rail needs, put in place by the setup | List, create (a label that exists keeps its colour and gets its description corrected), rename |
| `findPulls(query, all?)`, `setPullState(delivery, state)`, `repository()` | The deliveries that match a text, one closed or reopened, the repository's name, base branch and what the account may do | Merge request search and state change; a repository read |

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
sandbox's Claude settings (`bac-a-sable/`), the station's Max login (`connexion-max/`) and the app's own `claude` calls (sign-in, first launch).

**The switch (`engine/switch.ts`, #5860).** Every agent (cook, pass, manager, supervisor) starts on the station's `engine`, read at each launch
from its settings file (`BRIGADE_STATION_SETTINGS`; `engine` and `fallbackEngine`, one of the app's `ENGINES`, the second different from the first).
An engine says, in `quotaEnd(stream)`, when the quota its stream ran into is renewed; a run that ended on it marks its engine used up until then
(`<station>/kitchen/engine-quota.json`), and the next agents start on the fallback until that moment, then on the engine again by themselves. With no
fallback nothing starts and the launch says why. Each run's `meta.json` names its `engine`; the station's `en-service` file carries
`engine: { id, fallback, until }` for the app.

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
| `readAnswers(stream)` | The text of each turn of an agent's stream, oldest first (`final-answer.ts` then picks the answer that counts) | A stream the adapter can cut into turns, a line cut in half being skipped |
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
- `isolation`: the command is wrapped by `request.sandbox` (the `bwrap` partition), Codex's own sandbox is open for a write (`danger-full-access`) and read-only otherwise, and its `CODEX_HOME` is a private folder under the agent's temporary root: no `config.toml`, login, memory or `AGENTS.md` of the account is there.
- `network-filter`: the relay variables are in its environment and no key of another account (`OPENAI_API_KEY`) is; nothing opens its sandbox's network.
- `trusted-text`: `-c` overrides read no byte of the repository's `AGENTS.md` (`project_doc_max_bytes=0`) and switch off MCP servers, hooks, plugins, memories, history and skills (`skills.bundled.enabled=false`, `skills.include_instructions=false`: none of the repository, the machine or Codex itself); the input comes on its standard input.
- A station's setup that cannot supply one is told by `codexFor({ version, platform, enclosure })`: a Codex CLI older than `MINIMUM_VERSION` or silent on `--version` lacks `network-filter` and `trusted-text`; no sandbox to enter (none handed, or macOS, where Codex's Seatbelt profile is not written) lacks `isolation`. `missingSafeguard` then names it and the kitchen launches nothing. The real launch does this itself (`launcherOf`, through `engineOf` of `engine/index.ts`): it runs `codex --version`, reads the platform and tries the enclosure, then refuses with `no agent launched: <the missingSafeguard words>`.
- The `-c` keys (`project_doc_max_bytes`, `mcp_servers`, `features.codex_hooks`, `features.plugins`, `features.memories`, `history.persistence`, `skills.bundled.enabled`, `skills.include_instructions`) are those of Codex's published `codex-rs/core/config.schema.json` (github.com/openai/codex).  `MINIMUM_VERSION` itself is not tied to a release note: check it on a real station.

**How to cook on Codex** (a newcomer whose only engine is Codex; the guides are `installation-station.md` and `installation.md`, "Cooking on Codex"):
1. Install the Codex CLI where the station's account finds it (`codex`, or `BRIGADE_CODEX_BIN`), and name Codex as the station's engine (`engine` in the settings file, `BRIGADE_STATION_SETTINGS`).
2. Sign in to a ChatGPT subscription: on a server, run the installer with `BRIGADE_STATION_CODEX=1` (it runs `codex/connect-cli.ts` **instead of** the Max connection and installs no `claude`; it writes `/etc/brigade/codex.env`, which the unit loads, so that `BRIGADE_CODEX_CREDENTIAL_FILE` points to the sign-in, and the engine setting when none exists); in the app, `codex login`.
3. Nothing in the setup then asks for Claude: the installer, the app's prerequisites (`app/src/prerequisites.ts` lists Codex in Claude's place when the station's engine is Codex) and the first-launch check (`first-launch.ts`, which names the engine in its message) read the station's engine. `runtime/test/newcomer-codex.test.ts` proves it end to end with a fake `codex` and no `claude` on the machine: setup, a cook, the pass and the delivery.
4. Codex cooks only where it supplies its three safeguards (above): today a Linux station.

**The checklist of phase 2 (#5761, Codex) and of any other engine**: (1) write `<engine>/<engine>.ts` implementing `Engine`, with its command line
and its credential, and add it to `ENGINES` in `engine/index.ts` only when it really runs; (2) supply the three safeguards, each with its
proof in a test (`engine-seam.test.ts` shows how an engine without one is refused); (3) move what is still in `LEGACY` that the engine
must replace (the sandbox settings are a Claude Code format: the second provider writes its own); (4) the station's engine setting
(`app/src/settings-of-the-station.ts`, `ENGINES`) offers it, and the card says it, only from then on: **an engine that does not run is never offered**.

## Adding a provider

1. Write the counterpart of the `github/` folder in each seam you serve (`gitlab/`, with `gitlab/gitlab.ts`), implementing `TicketStore` and `CodeHost`; for an engine, follow its checklist above.
2. Name it in `runtime/src/shared/providers.ts` (`TICKET_STORES`, `CODE_HOSTS`), add it to the two factories (`gestures` in `runtime/src/kitchen/github.ts`, `app/src/gestures/providers.ts`): a project then declares it in its `.brigade/kitchen.json`. The account's gestures (sign-in, repositories, the store of small documents) are its counterpart in `app/src/account/`.
3. `runtime/test/seams.test.ts` already holds every other file, and every agent's instructions, to the interfaces: nothing outside the seams changes.
