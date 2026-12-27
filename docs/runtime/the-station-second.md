# The station's second

A station that serves a project has a **second** of its own: the one that answers the chef when the computer is asleep or
off. The chef talks to it through the project's [conversation channel](conversation-channel.md) (one secret gist, read
alike by the phone, the computer and the station). The station never names a project, an engine or a code host.

Code: `runtime/src/second/station-second.ts` (the loop), `runtime/src/shared/code-host/github/gist-transport.ts` (the one `gh` transport of a gist, the computer's shared list too), `runtime/src/second/station-file.ts`, `station-parking.ts`, `station-tickets.ts`, `hosting.ts` and `station-view.ts` (the
station's hooks and the file that tells them where the tickets are), wired by `kitchen/main.ts`. Tests: `runtime/test/station-second.test.ts` (a stand-in engine, a fake
GitHub, a real git repository) and `runtime/test/second-of-the-station.test.ts`.

## One turn of the station

At each turn of a project (after the kitchen's own), `stationSecond.turn()`:

1. **Finishes** a turn that ran: its answer is written as a message of the second (`where: station`, `replyTo` the chef's
   message) with the result `answered`, in one write; a run that ended with an error, no answer, or that was stopped,
   writes `failed` with its reason in one sentence (`the second's turn ended with the exit code 3`, `… took more than 8
   minutes and was stopped`, `… could not start: <why>`).
2. **Reads** the channel at the rate of its reading rule (once a minute, every 15 seconds while an answer is awaited,
   never during a quota pause: while no engine can start an agent the station reads nothing). It does not read while a
   turn of its own runs.
3. **Claims** the oldest waiting chef message it has not tried (the claim rule of the channel: with two stations of the
   project, one wins, the other leaves the message alone), then runs one turn.

A message is **tried once** by a station (`tried`, in `<state>/second/state.json`): a turn that fails is reported, never
retried in a loop; the chef writes again. A turn is stopped after 8 minutes (`TURN_LIMIT_MS`), before the claim's ten
minutes run out and another station may take the message.

## What the turn runs

- **Its own copy of the project**: a detached worktree of `origin/<base>` in `<state>/second/copy`, brought up to date and
  cleaned before each turn. It is launched through the engine seam like any agent (`kind: "second"`, read-only, in the
  project's enclosure and network gate), not interactively, with the calibration `opus`/`medium`.
- **The second's role and hooks, from one source** (`runtime/src/shared/second/`): the role (`role.md`), the hooks'
  declarations (`hook-of-the-file.ts`, `hook-of-parking.ts`, `hook-of-blockage.ts`, `launch.ts`), the blockage hook and the
  parking command's words and checks (`parking-command.ts`, `parking-words.ts`). The app imports them from there (the
  app's packages carry `runtime/src/`): there is no second copy to drift. The engine adapter renders them (`second` of
  `StartRequest`): Claude as `--append-system-prompt-file` and `--settings`; Codex has no hooks here, so the role leads
  its input. On macOS the sandbox's own settings and the hooks are merged into the one `--settings` Claude Code takes.
- **The same three hooks as on the computer.** The chef's queue at the start of a session (`station-file.ts`: the open
  tickets labelled `parked:chef` or `human`, in the very `awaiting` block the app writes, `shared/second/block-awaiting.ts`),
  the command that parks or unparks a ticket (`station-parking.ts`: the same command line, checks and exit codes, and the
  very writes of the app, `shared/second/parking-writes.ts`), and why things are blocked (the hook of `blockage-of-second.ts`, which reads the rail's cards the station
  puts in the copy before each turn, `station-view.ts`).
- **Its conversation continues from one message to the next**: the id of the session of its last answered turn is kept,
  and the next turn resumes it. The channel's messages the session has not seen (the chef's, and the second's own that were
  written on the computer) lead the input, oldest first; what the session already holds is not told again.
- **A file or photo attached to a message** is written in the copy at `.brigade-second/<message>/<n>-<name>` (the name the
  sender gave is cleaned: it never leaves that folder) and its path is given with the message.

## Directions become tickets

The station's second files tickets and comments with the station's **own access to the code host**: it is the one agent
that keeps `GH_TOKEN`, `GITHUB_TOKEN` and `GITLAB_TOKEN` of the station's environment (a cook, the pass, the manager and
the supervisor get none: `bac-a-sable/kitchen-launch.ts`). What it reads comes only from the chef's own channel and the
project's trusted tickets, as on the computer. It still runs in the project's enclosure, behind the project's network
gate. Which tickets it files, and how, is its role's, the same as on the computer; it files and labels them with
`station-tickets.ts` (`open`, `label`), which its queue hook gives it word for word, through the project's ticket store.

The channel is read from the gists of the account the station's `gh` is signed in as (a secret gist belongs to an
account): the computer and the station of one chef are signed in as the same account.

## Limits

- The station's hooks name no code host. Before each turn the station writes `hosting.json` in the copy (`hosting.ts`: the
  services the project declares, its repositories, the station's `gh`); each hook is given its path (`--hosting`) and
  builds the project's ticket store from it, as the kitchen does. A project whose tickets are on GitLab is parked, filed
  and read there.
- A claim is not renewed: a turn is stopped before it runs out (above).
