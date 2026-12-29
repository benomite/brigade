# TODO cards: how the chef answers them

A TODO card asks the chef a question (`Awaiting you`, in the words of [the glossary](glossary.md)). TODO is not a column (#3458): the `TODO (N)` list above the columns counts the cards and answers them. The answer should always be a click in the app and on the phone, never a typed command or a trip to GitHub. This page says which tickets the TODO shows, and the gesture that answers them today (epic #3218, ticket #3228).

## The TODO is the tickets parked for the chef (#4261)

Rule 13 of [the simplified process](superpowers/specs/2026-11-24-simplified-process.md): a ticket that waits for someone is **parked** — who, for what, until when. The chef's TODO is **exactly the tickets parked for the chef**: on GitHub, the open issues labelled `parked:chef` (`app/src/board/wait-of-chef.ts`, `app/src/board/parked-chef-github.ts`). Not in the TODO:

- a ticket parked for someone else (`parked`), even when the queue names it, or `Awaiting others`.
- a ticket parked for the chef that asks nothing (#6433): its trusted comments hold no request to the chef (no `Parked for the chef…: <words>`, no review or sketches request), though it has some (`asksTheChef`, `runtime/src/shared/design/decisions.ts`). That is the kitchen's failure, never a card to answer: it is not counted in `TODO (N)` nor on Home, and has no answer button. Where the TODO sits, an error line says `#N <title> · The kitchen failed to ask you a question here: there is nothing to answer.`, then `The kitchen puts it back on the rail, or asks you the real question, on its own within 15 minutes.` (`app/src/vue/todo/not-asked.js`); its board card is medium, with no action and the yellow tag `No question asked`. The supervisor reads it among the parked tickets, its line starting with `NO QUESTION` (`runtime/src/kitchen/gestures.ts`), and in that pass puts it back on the rail (`unpark`) or asks the chef the real question (`chef`). An issue with no comment at all (an alert the kitchen opened parked, a label set by hand) asks by its own text, and stays a card.

### The long-term question card (#6386)

One TODO card has no ticket: when no session of the second is open, the rail is empty (nothing queued, taken, in pass or parked), the backlog is empty (no open issue other than `idea` ones, no open epic) and the Direction of the product doc says nothing more (`## Direction` missing, or no open item under `### Next milestones`), the project view shows the long-term question the second would ask: where the project goes, for whom, what comes after the last milestone (named when the doc has one). Its only gesture, `ask the second`, writes the question in the second without Enter. It goes away as soon as a second opens, a ticket reaches the rail or backlog, or a next milestone is written; it is one card per project, and none when the product doc (declared in the project's `CLAUDE.md` bindings, read through the code host) cannot be read. The app reads it at each board reading: `app/src/board/direction-card.ts`, `app/src/vue/components/card/todo-direction.js`.

### Why a ticket is parked for the chef

The kitchen (`runtime/src/kitchen/`) parks a ticket for the chef with a comment that starts with `Parked for the chef` and says why: a cook answered `PARK:` with its product or design question (any other question of a cook, `STUCK:`, parks the ticket `parked` for the supervisor: `Parked for the supervisor by its cook: …`, #5300), or the manager parked it (its comment starts with `The kitchen's manager: Parked for the chef`). A ticket the manager gave no usable gesture is not parked for the chef: the kitchen asks the manager once more, and a second unusable answer parks it `parked` for the supervisor (`Parked for the supervisor: the manager gave no usable gesture for it, twice. …`, #5137). A ticket whose tries ran out is not parked for the chef: at the third refusal it gets `parked` for the supervisor, never `parked:chef`, so it stays out of the chef's TODO (#4600). A ticket the kitchen cannot unblock itself (a guard of the kitchen, a kitchen defect, a CI that gives no run) is put on the chef's TODO by the supervisor's `blocked` gesture, in the pass where it sees it: its card says `the kitchen cannot unblock it: <cause>`, who can act, what to do, and the kitchen defect with its fix pull request; an answer in words does not send it back to a cook, the kitchen says so on a new card (#6059). A pull request a review judged by the chef covers (its `paths` and its `proof`, in `.brigade/kitchen.json`: [`reglages.md`](reglages.md)) is parked for the chef too, as **one card whatever the review** (a protected zone, an epic as a whole, a delivery with captures; the card shows the proof next to its `reference` when the review has one), with `approved` beside `parked:chef` and the kitchen's request (`The pass approves PR #N, but …`): it waits for the chef's `merge` answer (`runtime/src/design/chef-approval.ts`).

### A TODO entry

Above the columns, `TODO (N)`, then one entry per ticket parked for the chef (`setTheTodo` in `app/src/vue/kitchen/kitchen.js`):

1. its number and title — a click opens its card, where its answer field and `ask the second` are;
2. what is asked — the last `Parked for the chef` comment of the kitchen, as it is. On an issue with no comment at all (the label set by hand on a new issue, an alert the kitchen opened), the card says so and asks anyway; an issue with comments but no request to the chef asks nothing, and is not an entry (above).

A `parked:chef` card is answered only in words: its entry has one button, `Answer`, which opens its card and its field, like its number (`actionsOfTodo`). On a project in read-only (#3163), the entries say what is asked, with no button.

### Answering sends the ticket on

The card has one gesture, **Answer**, and `Open on GitHub` (`app/src/card-todo.ts`). Answer posts the chef's words on the issue and removes `parked:chef` (`app/src/board-actions/answer-github.ts`): at the next reading the ticket leaves the TODO and goes back on the rail, and its cook reads the answer. For a pull request that waits for the chef's merge, only `Merge PR #N` (an answer marked `gesture=merge`) or an answer whose whole text is `merge` approves it; any other answer is a request for a change (#4878). The app does not merge: the kitchen does, if the pull request is still the change the chef was shown.

A failed answer never posts twice. A refusal from GitHub (a 4xx) wrote nothing: the card says `Nothing was sent. Your answer is still here.`, with `Try again` and `Change my answer`. After a timeout or a 5xx, the app reads the issue's comments before saying anything; it finds its comment or not. After a comment posted without its label change, `Try again` reads the issue, finds the comment, and only removes the label. The forms of the card are in `docs/design.md` section 3.

On the phone, Home lists the cards that have a question, and one opens full screen (`app/src/vue/home/question.js`): a `parked:chef` card is answered there the same way.

### Answering with files (#5797)

A card can ask the chef for files, and the answer carries them.

- **How a card asks.** The cook, after its `PARK:` line, writes one line per file: `FILE: <path in the repo> — <what it is>`. The kitchen adds to its `Parked for the chef` comment a marker `<!-- brigade:files branch=<branch> -->`, then a ``- `<path>` — <what>`` line per file (`filesMarker` in `runtime/src/kitchen/final-answer.ts`, called from `runtime/src/kitchen/kitchen.ts`). The branch is the ticket's own. A path that is absolute or has `..` is not asked. The app reads the marker into the card's `branche` and `fichiers` (`app/src/board/todo-github.ts`, `app/src/board/parked-chef-github.ts`).
- **Where the files land.** On the ticket's branch, in one commit. An asked file goes to its requested path (the chef may give a file for a path by its name or assign it to one). A file nobody asked for goes to the folder of the first requested path, or to `_inbox/` at the repo root when the card asks for nothing (`destinations` in `app/src/card-todo.ts`). A branch that does not exist yet is created from the ticket's base (`main`, or `epic/<n>`).
- **Written by the app, never by an agent.** The app writes the files through the code host (GitHub's Git Data API: blobs, tree, commit, ref) with the chef's token (`app/src/board-actions/write-files.ts`, called by `app/src/board-actions/answer-github.ts`). No agent's network access touches them. A retry after a timeout or a 5xx finds the commit that landed (its message carries a digest of the files) and never writes twice.
- **Size limit.** A file over GitHub's limit for a file in a repository, 100 MB (`GITHUB_FILE_LIMIT` in `app/src/code-host/github.ts`), is refused before anything is sent.
- **The check before sending.** Nothing is sent, and the card says why, when the card is unknown or changed, an attached file has no usable name, a file asked by the card was not given, the card asks for no files and names no branch, or a file has no content (`answerRead` in `app/src/card-todo.ts`, `answerOnGithub` in `app/src/board-actions/answer-github.ts`).
- **What the cook reads.** The files are written first; then the answer comment lists them: `Files written on <branch> (commit <sha>):` and a line per path. The cook resumes on its branch, where the files are.

### A change already merged: « to look at » (#6377, #6480)

The pass merges a screen change whose proof is made, and a risk-zone change that reopens no leg of the lethal trifecta (#6480, [`reglages.md`](reglages.md)); the chef looks at it afterwards, on a card that blocks nothing. The kitchen labels the ticket `look:chef` and comments `To look at: PR #<n> merged`, with the marker `<!-- brigade:look pr=<n> images=<hash> -->` and the before and after images; a change with no screen has `images=none` and the kitchen's sentence alone, which names its risk zone. A risk-zone change whose pass names a leg, doubts one or says nothing is a TODO card that names that leg in one line.

- **Which tickets.** Every open or closed issue labelled `look:chef` whose latest trusted comment is such a comment (`readToLookAt`, `app/src/board/look-github.ts`, the label's listing, open and closed, read with the TODO in `app/src/board/wait-of-chef.ts` at most once in five minutes per project, and read again at once after a gesture on a card: the app's GitHub budget is the rail's). The card is in `faits.toLookAt`, apart from `attend`: it is **not** a ticket waiting for the chef, it is counted in no `TODO (N)` and no `need a human`, and it blocks nothing.
- **What the card shows.** The ticket (number, title, link), the merged delivery (PR number, link) and the screens before and after, read from the proof the pass kept (`refs/brigade/proof/<ticket>`, the same reading as a design review, checked against the marker's `images` hash). When they cannot be read, the card says why and links the images of the comment.
- **Dismiss** removes `look:chef` in one gesture; the card leaves the list at the next reading (`dismissLook`, `app/src/board-actions/look-github.ts`).
- **A remark** files a new ticket on the rail (labels `product` and `fire`) whose body links the ticket and the PR and quotes the remark, then removes `look:chef` (`remarkOnLook`). The body carries a key made of the card and the words. A failed sending never files twice: after a timeout or a 5xx, and on every retry, the open tickets are read for that key before anything is filed; a ticket filed whose label was not removed is only unlabelled on the retry.
- **Where.** The list `To look at (N)` next to the project's TODO (`app/src/vue/todo/look.js`) and under the questions on Home; the same gestures on the phone (`app/src/actions-github-phone.ts`). A project in read-only shows no button.

### What is not an answer

- `ask the second` is the secondary action of every card, never an answer.

## Where this was read

Runtime: `runtime/src/kitchen/decide.ts`, `runtime/src/kitchen/kitchen.ts`, `runtime/src/design/chef-approval.ts`, `runtime/src/kitchen/final-answer.ts`. App: `app/src/board/wait-of-chef.ts`, `app/src/board/parked-chef-github.ts`, `app/src/board/todo-github.ts`, `app/src/card-todo.ts`, `app/src/board-actions/answer-github.ts`, `app/src/board-actions/write-files.ts`, `app/src/code-host/github.ts`, `app/src/vue/components/card/`, `app/src/vue/kitchen/kitchen.js`, `app/src/vue/todo/todo.js`, `app/src/vue/parked/parked-todo.js`, `app/src/vue/vue.js`, `app/src/vue/home/question.js`.
