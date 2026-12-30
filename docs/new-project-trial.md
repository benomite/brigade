# The new project trial

One trial, replayable by anyone from this page: how long, and how many tokens, from a one-paragraph brief to a proof of concept running
end to end. The epic it serves is done when the trial, played on two kinds of project, passes **within one day** each.

## The setup

1. An empty repository on the code host, with nothing in it but what the host creates.
2. Add it to Brigade as a new project (the add-project screen) and start the kitchen on this computer.
3. Give the second the brief of the project to play, as is, in its panel. Nothing else: no stack, no plan, no file.

## The path

1. The second writes `## Direction` › `### Proof of concept` in the product doc (`End to end: <one sentence>`, then `- [ ] runs end to end`)
   and shows it to the chef (see "The proof of concept" in `docs/app.md`).
2. The second files first the ticket that makes the thinnest version run end to end, with the project's `- **Play** :` binding; the kitchen
   cooks the tickets that bring the proof of concept closer, and only those.
3. At each milestone, the chef plays the build from the "play the build" card (`docs/todo-cards.md`) and answers on the card.

## The stop

The chef plays the build, and when it runs end to end, says so: the second checks `- [x] runs end to end`. That commit ends the trial.

## Reading the time and the tokens

The time starts at the first run the kitchen recorded for the project, which is within minutes of adding it, and stops at the commit on
the base branch that checked the box. One command prints both, the tokens and the time.

```sh
BRIGADE_STATION_DIR=<station> node runtime/src/kitchen/main.ts tokens <project> --total
{"roles":{"cook":0,"pass":0,"manager":0,"supervisor":0,"closer":0},"total":0,"firstRunAt":"2026-01-01T10:00:00.000Z","checkedAt":"2026-01-01T19:30:00.000Z","hours":9.5}
```

`total` is every token of every run recorded for the project (the kitchen's own records, `tokens.jsonl`, written by
`runtime/src/kitchen/run-cost.ts`), runs with no ticket included, and `roles` splits it. `firstRunAt` is the start, `checkedAt` the date
of the commit that checked `- [x] runs end to end` in the project's product doc (read from the station's clone, after the kitchen fetched
it), and `hours` the time between them. While the box is not checked, `checkedAt` and `hours` are `null`.

The trial passes when `hours` is under 24.

## The briefs to play

**A 3D game.** A small game seen in three dimensions: the player moves a character around a room with the keyboard and the mouse, picks up
ten objects scattered in it before a one-minute timer ends, and sees the score at the end with a button to play again. One level is enough,
with simple shapes and no sound.

**A web app.** A small web app where one person keeps a list of books they want to read: they add a book with a title and an author, mark
it as read, remove it, and filter the list by read or not. The list is still there when the page is opened again. One page is enough, with
no account and no login.

## Results

One line per play. Replace nothing: add a line each time the trial is replayed.

| kind of project | brief | time | tokens | under a day |
| --- | --- | --- | --- | --- |
| 3D game | the 3D game above | | | |
| web app | the web app above | | | |
