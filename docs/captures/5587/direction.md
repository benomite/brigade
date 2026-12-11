# Direction for the newcomer path: C, the board from the start

**Chosen:** C. Sketches A (one stage at a time) and B (a rail of three steps) are dropped.

**The chef's words:** `decision=choose choice=C`, with no comment. (Ticket #5588, 2026-12-10.)

**The idea:** the demo is a real project on the real board. The newcomer learns the real screen from the first minute; there is no separate wizard, no rail, no step counter. The image is `direction.png` (panel "C — The board from the start").

## The four screens

### 1. Welcome
A sheet "Welcome" laid over the dimmed board shell (sidebar, then the board columns TODO / COOKING / PR / DONE behind it). It reads "Two checks, in place on the board" and lists the prerequisites, each as a row with a status dot, a name, a one-line state and a right-hand action:
- **GitHub**: green dot, "Signed in", "Ready". When missing: amber dot, "Not signed in", button `Sign in with GitHub`.
- **Claude**: amber dot, "Not logged in", button `Log in to Claude`. When ready: green dot, "Ready".
- A prerequisite the app cannot fix with a button says exactly what to do instead of showing a button.

It comes before anything else, and goes away by itself once both are ready.

### 2. Demo offer
No project yet: an empty sidebar and a centered "No project yet". One line, "Try Brigade on a demo repository we create for you", one primary button `Create the demo`, and a quiet text link "or add your own project" below it. Nothing else on screen: no update banner, no "not up to date".

### 3. Demo progress
The demo project (`brigade-demo`) appears in the sidebar and the real board opens on it. The demo ticket (#1, "Add a greeting") is followed live: queued in TODO, then in COOKING with "on this Mac" and a running timer once a cook takes it. The newcomer sees the ticket move between real columns.

### 4. PR ready, then merged, then own project
The ticket reaches the PR column as "ready to merge" with a `Merge` button on the card: the newcomer merges it themself. Once merged (card in DONE), a bar under the board says "Merged? That was the whole loop. Next: add your own project" with one button `Add my project`. That is the single step toward their own project, which comes second.
