# Where Brigade runs, and what a project declares

## The stations Brigade supports

A **station** is the machine that makes the cooks work (see [`glossary.md`](glossary.md)). Brigade's stations are:

- **macOS**, on Apple silicon (the station runs under your account, with `launchd`);
- **Linux with systemd** (Debian 12 or newer, or a derivative such as Ubuntu; `amd64` or `arm64`);
- **Windows**, on a PC (`x64`), installed by `installer-station.ps1` (it runs under your account, started at logon; no sandbox is available there, so its kitchen launches no cook, and it serves the second).

Whatever the station, it can run a project's second for the projects it serves: the same role, queue context, hooks and engine as the computer's Second tab, so the second works with the chef's computer off ([`runtime/README.md`](runtime/README.md#running-a-projects-second-on-the-station)).

This is an **assumed limit**: Brigade is built, tested and run on these three, and it does not try to hold elsewhere. It is not a limit of
the projects: any project, in any language, can be cooked by a station of these three kinds.

**Not supported as a station:**

- any other operating system;
- Intel Macs;
- Linux without systemd (Alpine with OpenRC, for example), and a container or a WSL where systemd does not run as the init;
- a disk on `nfs` or `cifs` for `/var/lib` (the project lock depends on it).

The install steps are in [`installation-station.md`](installation-station.md); the app's own platforms are in [`installation.md`](installation.md).

## What a project declares for Brigade to run it

Brigade names no language, tool or code host of its own. A project tells the kitchen what it needs, in files of its repository, read from
its base branch and changed by a pull request ([`reglages.md`](reglages.md)):

| What | Where it is declared | Doc |
|---|---|---|
| **Commands** an agent may run | `.claude/brigade/bac-a-sable.json` | [`runtime/bac-a-sable.md`](runtime/bac-a-sable.md#the-commands-an-agent-may-run-claudebrigadebac-a-sablejson) |
| **Worktree setup**: what a fresh worktree needs before a cook starts | `.claude/brigade/worktree-setup.sh` | [`runtime/README.md`](runtime/README.md) |
| **Generated files** a tool writes, left out of the chef's approval | `"generatedFiles"` in `.claude/brigade/projet.json` | [`reglages.md`](reglages.md#claudebrigadeprojetjson) |
| **Tools** and what each needs (secret, capability) | `.brigade/tools.json` | [`tools.md`](tools.md) |
| A tool's **need for a screen** | to come (#6346, not merged yet) | to come; until then, [`tools.md`](tools.md#declare-a-tool) says how the pass gives a screen |
| The **stations** that may cook it | `"stations": {"names": […], "traits": […]}` in `.brigade/kitchen.json`: a station may if its name is listed or it carries every listed trait (its settings file's `"traits"`); any other station refuses the project, `station-not-allowed` in `en-service` | [`reglages.md`](reglages.md#stations-that-may-cook-the-project) |
| **Code host** (and ticket store) | `"codeHost"` and `"ticketStore"` in `.brigade/kitchen.json` | [`seams.md`](seams.md) |

What still goes out of the station for a project with these rules is in [`what-leaves-the-machine.md`](what-leaves-the-machine.md).

A whole project that declares all of this, with its sources, its tests, its CI and its proof tool, is [the demonstration project](demo-project.md).
