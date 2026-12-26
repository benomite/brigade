# A Mac serves a project with the kitchen

The kitchen (`runtime/src/kitchen/main.ts`) serves the projects of `<BRIGADE_STATION_DIR>/kitchen/projects`. On a
Mac, it is the station itself: the app runs it as this computer's station (`PRINCIPAL`,
`app/src/workstation/role.ts`), with `BRIGADE_STATION_DIR` set to the station's folder, or the launchd agent that
`installer-station.sh` writes runs it when the app does not. Only one runs at a time (`app.pid`).

## Declare the project

Add one line to `<BRIGADE_STATION_DIR>/kitchen/projects` (create the `kitchen/` folder if needed):

```
<name> <owner/repo> <base> [PLACES=<n>] [CLONE=<path>] [TICKETS=<project>]
```

- `CLONE=` points at an existing clone; without it, the clone is `<BRIGADE_STATION_DIR>/<name>/depot`. The kitchen's
  state and worktrees go to `<BRIGADE_STATION_DIR>/kitchen/<name>/`.
- No restart is needed: the kitchen reads the file again at every turn. If the kitchen exits, what holds it starts
  it again. Stopping it stops no agent: agents in flight keep running under their relays.

Before it starts any git, `gh` or agent step, the kitchen checks that its working directory and its binary
exist (`runtime/src/shared/restart-check.ts`, #4882). An app update that removes the copy of the app the kitchen runs from
takes both with it, and every `gh` would then fail with `Unable to read current working directory`. When one is
gone the kitchen logs once, `restarting from the installed app: its working directory <path> no longer exists` (or
`its binary <path> ...`), and exits with code 75; what holds it (`app/src/workstation/station.ts`) starts it again from the installed app: on code 75 it reads the installed app's
entry point again (`installee`) instead of reusing the path it holds in memory, and takes the working directory from it (the background host, which itself exits when its own runtime or `node` is gone so that launchd restarts it from the
current definition). A kitchen a person stopped (SIGTERM, SIGINT, "Quit the station") exits through no check and
is not started again.

To stop serving a project, remove its line from `kitchen/projects`.

## What the sandbox needs

On macOS the kitchen launches every agent (cook, pass, manager, supervisor) inside Claude Code's sandbox, with
the project's network allowlist (the hosts of the tools in `.brigade/tools.json` on its base branch). See
[`bac-a-sable.md`](bac-a-sable.md), "The kitchen on a Mac". The detection
(`runtime/src/bac-a-sable/detection.ts`) needs:

- Seatbelt: `/usr/bin/sandbox-exec` exists;
- a `claude` recent enough to read the sandbox configuration (`MINIMUM_VERSION` in `shared/sandbox-probes.ts`);
- `HOME` set to an absolute path, and absolute paths in the project's caches variable, `BRIGADE_SANDBOX_CACHES`.

## When the sandbox is missing

The kitchen launches **no agent** for the project: no agent ever runs without its safeguards. The station's log
says why in one line, `no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not
usable — <reason>`. Fix what the reason names (most often `claude update`); the kitchen tries again at its next
turn, with no restart. If the Mac cannot get a sandbox, serve the project from the box instead: move its line to the
box's `kitchen/projects`.

## When the Mac sleeps or loses its network

The kitchen pauses (#6278, `runtime/src/supervision/station-pause.ts`): while the network is lost it takes no turn, and neither that time
nor a sleep counts toward a limit. What failed meanwhile (a take, a cook or a pass that ended in error, a proof) counts no try,
parks nothing and files no repair ticket: once the network is back, it is taken, judged or drawn again on its own. The
station's journal says each pause (`the station slept from …`, `the station has no network …`, `the network is back …`).
