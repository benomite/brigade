# Brigade documentation

Brigade is a team of AI agents that works your tickets, on GitHub or on GitLab (gitlab.com). You write a ticket and put the
label `fire` on it. A **cook** (a `claude` session) takes it in its own git worktree, implements
it and opens a pull request. The **pass** judges that pull request — gates, CI, an independent
review — and merges it. A desktop app shows all of it: your projects, the **rail** of tickets, the
cooks in flight, and a terminal where **the second** helps you write and prioritize tickets.

This page is organized by what you want to do. The words (*cook*, *rail*, *station*, *pass*,
*served*…) are those of the [glossary](glossary.md). For the repository itself — its layout, how to
contribute and the release notes — go back to the [repository root](../README.md).

## Start here

- [Install brigade and cook your first ticket](installation.md) — the whole path for Mac and
  Windows, from the download to the first merged pull request, with the steps for the unsigned app.
- [Install brigade on Linux](installation-linux.md) — the Linux x64 app, as an AppImage.
- [Tutorial: add a first project and cook its first ticket](tutoriels/premier-projet.md) — add one
  project, open one ticket as a GitHub issue, watch a cook work it, review the delivery at the pass,
  and merge.
- [The time of each step of the newcomer path](newcomer-times.md) — the file the app writes, and how to read the total from first opening to merged pull request.
- [The stranger trial](stranger-trial.md) — the protocol to play the install on a fresh virtual machine, as someone who knows nothing of Brigade, and where the report goes.
- [The new project trial](new-project-trial.md) — one replayable trial: the time and the tokens from a one-paragraph brief to a proof of concept running end to end.
- [Tutorial: install brigade on a Mac](tutoriels/installer-sur-mac.md) — from a Mac with nothing on
  it to the app installed and the station of your Mac running.
- [Try it](../README.md#try-it) — the short version, in the repository's README.
- [The brigade plugin for Claude Code](plugin.md) — `/brigade:start`, `/brigade:ask`, `/brigade:ticket` and `/brigade:todo` from any Claude Code
  session: how to install it, and how it lives beside the app's own plugin.

## Run a station

For people who run a station on a server.

- [Install a station on a server](installation-station.md) — a station on a Debian server (with
  systemd), installed once per machine. There is no separate Linux tutorial.
- [Where Brigade runs, and what a project declares](stations-and-declarations.md) — the stations supported (macOS and Linux with
  systemd, an assumed limit, and what is not) and the one list of what a project declares.
- [What leaves the machine](what-leaves-the-machine.md) — for a project with governance rules, everything that still goes out of the station, and what never does.
- [The demonstration project](demo-project.md) — a C library built by `make` on GitLab, taken from a ticket to a merged merge request: what Brigade needs of a project that is not its own, and how to see it work on your station.
- [Install a station](installer.md) — the walkthrough of the station installation, with its
  checks.
- [Shared configuration and one station per project](superpowers/specs/2026-12-01-shared-config-design.md) — approved,
  not built yet: projects follow the user across apps and stations, and a lock in each repository lets only one
  station cook it. The [plan of its first step](superpowers/plans/2026-12-01-one-station-lock.md) covers the lock.
- [One station](superpowers/specs/2026-11-27-one-station-design.md) — the design of epic #4245, replaced by the one
  above. Kept for reference only.
- [One repository per ticket](superpowers/specs/2026-12-02-ticket-repos-design.md) — approved, not built yet:
  each ticket gets a repository of its own, so agents never write where the kitchen's git works.
- [App design and design review](superpowers/specs/2026-11-29-app-design-and-review-design.md) — one source of
  truth for the app's design, new screens, and the chef's design review; its
  [plan](superpowers/plans/2026-11-29-app-design-and-review.md) lists the steps.

## Add a project and cook its first ticket

- [Tutorial: from a production error to a fixed ticket](tutoriels/erreur-de-production-a-ticket-corrige.md) — connect
  Sentry to GitHub so a production error opens an issue labelled `fire`, and follow it to the merged fix.
- [The app, screen by screen](app.md) — what each part of the app shows and what you can do there.
- [The three levels of settings](reglages.md) — where a setting lives: the project, the station, or
  the app.

## Understand how brigade works

- [Project tools](tools.md) — how a project declares an outside tool (`.brigade/tools.json`), how a station holds its secret, how a cook calls it, and why a tool with a secret is run by the kitchen only.
- [The glossary](glossary.md) — the one English word for each object of the product.
- [The kitchen](runtime/README.md) — the runtime: one loop that reads GitHub, decides, and launches
  the agents; where it runs, and how a ticket's labels say its state.
- [The two services](seams.md) — the ticket store and the code host: the gestures of each, what GitLab supplies as the second
  provider, and what a next one (Notion, Postgres) must supply.
- [The agents' sandbox](runtime/bac-a-sable.md) — what an agent may do on the network, on Linux and
  on a Mac.

## Contribute to brigade

- [Contributing](../CONTRIBUTING.md) — how to propose a change to the repository.
- [The repository root](../README.md) — the project's overview and the protocol as the chef lives it.
- [Worktrees, gates and the team's conventions](../CLAUDE.md) — the rules a contributor and a cook
  follow in this repository.
- [The kitchen on a development workstation](runtime/README.md#on-the-dev-workstation) — how to run
  and test the runtime, and the rules of this repo.
- [The app's development](app.md) — how the app is built and started on a development workstation.
