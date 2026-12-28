# The agents' sandbox

On a Mac, every command an agent runs goes through the sandbox of Claude Code. Brigade writes its configuration
(`runtime/src/sandbox/configuration.ts`) and hands it to `claude` with `--settings`. On Linux, every agent runs
inside the `bwrap` partition (`runtime/src/launch/partition.ts`), which hides the state, the clones and the secrets of every
project, and goes out only through its project's gate.

## The kitchen on a Mac

The kitchen (`runtime/src/kitchen/`, #4483) launches every agent — cook, pass, manager, supervisor — inside
the same sandbox when it runs on macOS (`runtime/src/launch/kitchen-launch.ts`). The network list is the project's
the hosts of the tools without a secret in `.brigade/tools.json` on its base branch, read before each turn. A cook writes only in its worktree (and the
project's caches); a read-only launch (pass, manager, supervisor) writes nowhere. When the detection fails
(`runtime/src/sandbox/detection.ts`: no Seatbelt, or a `claude` too old), the kitchen launches no agent for
the project and logs why in one line, `no agent launched: on macOS every agent runs inside Claude Code's sandbox,
and it is not usable — <reason>`, again only when the reason changes; it tries again each turn.

## What an agent may do on the network, on a Mac

| An agent may | Detail |
|---|---|
| Reach the allowed hosts | Only the hosts of the project's network list, plus the ones Claude Code and GitHub need to work (`anthropic.com`, `claude.ai`, `claude.com`, `github.com`, `githubusercontent.com` and their subdomains). A host outside the list is refused in every permission mode (`strictAllowlist`). An empty project list adds none. |
| Open a local port, on loopback only | `allowLocalBinding` is `true`: a command may listen on a port of `localhost` (`127.0.0.1`, `::1`). Examples: Gradle, which talks to its daemon through a local port; a local test server started by a test suite. |

What stays closed:

- Opening a local port **does not** open a host: the list of outbound hosts is the same with or without it. The configuration adds no wildcard and no address to it.
- Unix sockets stay refused (`allowAllUnixSockets: false`).
- Loopback only is the sandbox's own rule (Seatbelt, as Claude Code applies it for `allowLocalBinding`), not a setting of Brigade: the configuration has no field that picks the address, and this was not verified on a Mac: Brigade's tests run on Linux and cannot probe the kernel. They assert that the configuration sets `allowLocalBinding` and adds no host.

## A project with a Playwright suite (#5450)

A station installs no browser: the Playwright version belongs to the project, and so do the browsers it needs. The
project downloads them itself, inside the filter, and the station's job is only to let it:

- List the two hosts Playwright downloads browsers from as the hosts of a tool in `.brigade/tools.json`: `cdn.playwright.dev` and
  `playwright.download.prss.microsoft.com`. Without them the filter refuses the download, and `playwright install`
  dies with "Failed to download Chrome for Testing" (the browser is then missing: `browserType.launch: Executable
  doesn't exist`). Declare them on the base branch: the list is read there, before each turn.
- Run `npx playwright install chromium` in `.claude/brigade/worktree-setup.sh`, after the `npm ci`. The browsers land
  in `~/.cache/ms-playwright`, one of the project's own caches, so the cooks of that project share one download.
- Proof on a cook station: `npx playwright install --dry-run chromium` shows the browser installed, and a minimal
  Playwright test that launches Chromium passes.

The kitchen's base list stays closed on purpose (`runtime/src/sandbox/network.ts`): a new outside host is the project's
declaration, never the station's default. `runtime/test/reseau.test.ts` checks that these two lines are valid and open
those two hosts only.

## The commands an agent may run (`.claude/brigade/bac-a-sable.json`)

An agent runs exactly the commands its project declares, and Brigade knows none in advance: no language, package
manager, interpreter or engine is built in. Declare, on the base branch, in `verification`, every command your gates
and your proof tool need, each as its leading words (arguments after them are free):

    {"verification": ["make test", "./bin/proof"]}

How it is judged, word by word, before each command:

- The command must start with a declared entry (`make test --jobs 4` passes, `make clean` does not). A chain with `;`
  passes only if every link does. Reads (`ls`, `cat`, `head`, `tail`, `wc`, `pwd`) and `mkdir -p <folder of the worktree>`
  always pass, and so do `git mv`, `mv` and `cp` with two or more paths of the worktree and no option (moving binary assets).
- Refused whatever is declared: `&`, `|`, `$`, backticks, redirections, quotes, a `..` or an absolute or `~` path in a word,
  and a leading assignment of `PATH`, `HOME`, `SHELL`, `IFS`, `ENV`, `BASH_ENV`, `LD_*` or `DYLD_*` (the general list: nothing in it belongs to a language).
- A malformed entry (empty, not a string, with a forbidden character or a path out of the worktree, a leading
  assignment) refuses the whole declaration, and the message names the entry. An unknown key is refused too.

A project with a `.claude/brigade/gates.sh` and no `bac-a-sable.json` is not left with reads only: the kitchen derives `verification` from the
programs the gates script runs (`runtime/src/sandbox/project-declaration.ts`) and the commands of `.brigade/tools.json`, leaving out shells and
escapes (`bash`, `env`, `rm`, `curl`, `git`…). The file, when present, wins.

Brigade's own file lists its package scripts (`pnpm test`, `pnpm typecheck`…), the `.claude/brigade/gates.sh` gates and
the `scripts/capture-ecran/outil.sh` proof tool.

## The project's worktree setup and its tools (#6489)

A project whose tools are not on the machine (an engine, a compiler, a runtime) installs them in
`.claude/brigade/worktree-setup.sh`. The kitchen runs it before each start of a cook, the first and every next one, as
`.claude/brigade/worktree-setup.sh <ticket> <worktree>`, in that cook's own enclosure and through its project's gate, without
the engine's credential (`runtime/src/worktree-setup/`). Its output goes to the run's `stream.jsonl.stderr`; a setup
that fails still lets the cook start.

- **What it prints**: one `export NAME=value` line per variable, on its standard output, for example
  `export PATH="$HOME/.cache/<project>-<tool>/<version>/bin:$PATH"`. A value is bare, `"double-quoted"` (`$NAME` and
  `${NAME}` are read from the cook's environment, earlier exports included) or `'single-quoted'` (kept as is). Any other
  line is only shown.
- **Where it may install**: in a folder its cook may write; the cook then reads and runs what is there. The project
  chooses it; a setup that finds the right version there installs nothing:
  - on Linux, under `~/.cache` (or an entry of `BRIGADE_SANDBOX_PRIVATE`): the partition gives each project its own,
    kept from one launch to the next and shared by its cooks, so an install made outside a cook is not seen there; the
    rest of the account is read-only;
  - on macOS, a folder of `ecriture` in `.claude/brigade/bac-a-sable.json` on the base branch (`"ecriture":
    ["~/.cache/<project>-<tool>"]`), a station cache (`BRIGADE_SANDBOX_CACHES`) or a package manager's cache. The setup
    runs under Seatbelt with the base rules of a ticket's git steps (no Mach service, no app opened), the cook's writes
    and forbidden reads, and no network but the loopback.
- **What the cook sees**: the exports are in every command it runs, so `.claude/brigade/gates.sh` finds the tools. On
  Linux they are the agent's environment, inside `bwrap`. On macOS they are `<worktree>.exports.sh`, which Claude Code
  sources before each Bash command inside its sandbox (`CLAUDE_ENV_FILE`), never the environment of `claude` itself,
  which runs outside it; declare the gates in `verification` so that the cook may run them.

## When the machine has no sandbox

The kitchen does not guess. On macOS, when the detection fails, and on any other system without `bwrap`
(`BRIGADE_SANDBOX_BIN` not set — Windows, a Linux desktop), the kitchen launches **no agent** for the project, and the
station's log says why in one line, again only when the reason changes. Serve the project from a station that has
its sandbox: the box, or a Mac with a recent `claude`.
