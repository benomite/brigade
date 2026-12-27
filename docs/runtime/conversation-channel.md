# The conversation channel

The chef talks to a project's second from the computer or the phone, and the second answers from any station that serves
the project, even with the computer off. The conversation is kept in **one secret gist per project, on the chef's GitHub
account**. The station, the computer and the phone all read and write that gist, and nothing else. (An issue is ruled out:
it would be public on a public repository.)

Code: the format is `app/src/second/channel/conversation.ts` (pure, no `node:` module, so the phone can bundle it); the logic
over a transport the caller injects (list, read with an ETag, create, update) is
`runtime/src/shared/conversation-channel.ts`. Nothing names a project: it is told by the numeric ID of its repository,
whatever the code host. Tests: `runtime/test/conversation-channel.test.ts`. What the station does with it: [`the-station-second.md`](the-station-second.md); its transport is `runtime/src/shared/code-host/github/gist-transport.ts`, the one `gh` transport of the computer (the shared list too) and the station.

`current()` reads the conversation as it is written now, never from the cache (a write empties the cache): the answering station tells its second what it reads there.

## The gist and its files

The gist is found the way the shared list's is (`app/src/shared-list/`): by a marker file. Only gists whose
`brigade-conversation.json` names the project's ID and is not `replaced` count. With several, the oldest is used, then the
lowest ID. A gist is created only by a write (the first chef message), then looked for again, in case another device
created one at the same time.

Every file is written once under its own name, so two writers never overwrite each other (a gist has no compare-and-swap):

| File | Written by | Holds |
|---|---|---|
| `brigade-conversation.json` | whoever creates the gist | `format`, `marker`, `project` (the repository ID), `replaced` when the gist was replaced |
| `message-<id>.json` | the chef's device, or the answering station | one message: `id`, `author` (`chef` or `second`), `where` (`phone`, `computer` or `station`), `at` (ISO time), `text`, `files` (name, type, decoded size, file name), `replyTo` (the chef message a `second` message answers) |
| `file-<id>-<n>.b64` | the writer of message `<id>` | attached file number `n`, encoded in base64 (a gist holds text) |
| `claim-<id>_<station>.json` | a station | `message`, `station`, `at`: the station takes message `<id>` |
| `result-<id>.json` | the station that holds the claim | `state` (`answered` with `answer`, the ID of the answer message, or `failed` with `reason`), `station`, `at` |

A message ID is the time in base 36 (nine characters) then a dash and 4 to 12 random characters, so IDs sort by time. The
conversation is the `message-` files in order of `at`, then ID. Unknown fields are ignored; a file that does not parse
(bad author, place, time, ID, file reference...) is left out and named in `unreadable`; nothing in it is ever executed.

## The states of a chef message

- **waiting**: no `result-<id>.json`. Every chef message starts here.
- **answered**: `result-<id>.json` with `state: answered`, and the answer is the `second` message it names.
- **failed**: `result-<id>.json` with `state: failed` and its `reason` (shown to the chef, who may write again).

A `second` message has no state.

## Who writes what

- The chef's device writes `message-<id>.json` (and its `file-` files), nothing else. It never writes a claim or a result.
- A station answering writes, in this order: its claim, then (if it won) one write holding the answer message and the
  result, or the result alone when it fails.
- The phone only reads and posts chef messages; a station never writes a chef message.

## Answered once: the claim

Two stations of a project can see the same waiting message. Each writes its own claim file, waits 2 seconds (`SETTLE_MS`,
so a claim written at the same moment lands), then **reads the gist again, without the cache**, and takes the message
only if its claim is the winner: the earliest `at`, then the lowest station ID, among the claims younger than ten
minutes (`CLAIM_TTL_MS`). A claim older than that is a station that died: another station may then claim the message. A
station answers (or fails) only after reading again that the message is still waiting and that it still holds the
winning claim, so the loser, and a station whose claim expired, never answers. A station that finds a message already
answered or failed does not claim it.

The limit of the rule: it holds as long as the stations' clocks agree within the settle wait (a few seconds) — a
claim written later with an earlier clock, after the other station already read back, would not be seen.

## Size limits

- A text file (message, claim, result) is read up to 16 KiB; the text of a message is 8 KiB at most; a message holds up to
  4 files.
- **An attached file is 5 MiB decoded at most** (`MAX_ATTACHMENT_BYTES`). No figure was known: a phone photo is usually 2
  to 5 MiB, and 5 MiB is the simplest round limit that holds one. Encoded in base64 it is 6.7 MB, under the 10 MB GitHub
  serves for one gist file. A file over the limit is **refused before anything is written**, with its reason (`the file
  <name> is <n> bytes, over the limit of 5242880 bytes (5 MiB)`); a sender that holds a bigger photo shrinks it first.
- A gist holds **300 files at most** (`MAX_FILES`): GitHub returns only the first 300 of a bigger gist and flags it
  `truncated`. A reading flagged `truncated` is **refused** (read, claim, answer and fail all throw): files missing would
  put an answered message back to `waiting` and a station would answer it again. A chef message that would take the gist
  past 300 files is refused with its reason. The transport returns each file's whole content (it follows `raw_url` when
  GitHub cuts a large file). The conversation is never pruned yet: a long one will need a rotation, which is not part
  of this channel.

## The reading rule

The reading rule of `docs/app.md` § On the phone holds for every reader (station, computer, phone):

- A project's gist is read **at most once a minute** (`READ_EVERY_MS`), with its ETag: a 304 answer costs no quota.
- **While an answer is awaited** (the reader's own chef message is under ten minutes old and has no result, or any
  reading shows a waiting chef message under ten minutes old) it is read **every 15 seconds** (`AWAITING_EVERY_MS`). After
  ten minutes, or once the message has its result, it is back to once a minute.
- **During the quota pause nothing is read**, awaiting or not: the reading returns the last conversation it had, with
  the status `paused`. The faster reading never goes past the pause.
- A failed reading is shown to every reader until the next real reading succeeds, and a gist that is gone or replaced is
  looked for again at the next reading.
