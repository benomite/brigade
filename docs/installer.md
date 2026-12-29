# Install a station

A **station** is the machine that cooks your tickets: a Linux server with systemd, or a Mac. Windows is not supported. You need
a GitHub account and a Claude Max subscription (an API key does not fit).

**One command, in a terminal on that machine:**

| System | Command |
|---|---|
| Linux (Debian, Ubuntu, systemd) and Mac | `curl -fsSL https://github.com/benomite/brigade/releases/download/station/installer-station.sh \| sh` |

It installs the station, starts it, and keeps it up to date. Rerunning it is safe.

**Sign in, once each.** The command asks for them at the end: GitHub (`gh auth login --web`), then
Claude (your Max account). Nothing else is written by hand.

More: [`installation-station.md`](installation-station.md) (what the command puts in place, updates,
the Max token), [`installation.md`](installation.md) (the app, and a first ticket),
[`app.md`](app.md) (every screen).

## Stop serving a project

A station serves every project that has a line in its `kitchen/projects` file, and reads that file again at each turn.
Deleting a project's line stops it there: no cook starts again for it. Its clone, its state (`kitchen/<name>/`) and the
station's log stay. Adding the line back serves it again.

### On this computer

`Remove from the app…` (the project's Settings) asks whether to stop serving it here too:
`Yes, remove "<name>" and stop serving it here` deletes its line from this computer's `kitchen/projects`;
`Yes, remove "<name>" from the app only` leaves it served, and the notice gives the file and the line to delete.

### On another station

The notice names the station that still serves the project. On that station, open its `kitchen/projects` file in a
text editor, delete the line that starts with the project's name followed by a space, and save:

| Station | File |
|---|---|
| A Linux server installed by the command above | `/var/lib/brigade/kitchen/projects` |
| A Mac (the command above, or Brigade's app) | `~/.config/brigade/station/kitchen/projects` |
| A Linux computer running Brigade's app | `~/.config/brigade/station/kitchen/projects` |
| A Windows computer running Brigade's app | `%USERPROFILE%\.config\brigade\station\kitchen\projects` |

A station started with `BRIGADE_STATION_DIR` keeps it in `$BRIGADE_STATION_DIR/kitchen/projects`.
