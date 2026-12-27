# Project tools

A project's **tools** are the outside services and commands its cooks may use: install packages, ask a voice service for
the audio of a line of dialogue, push a build to a store. The project declares them in `.brigade/tools.json`, on its base
branch. A tool that holds a secret is run by the kitchen, never by the agent.

## The security rule

In the chef's words: **a tool that holds a secret is run by the kitchen, never by the agent, so the agent never holds
private data and a way out together.** An agent that reads untrusted content and could both hold a key and reach the
network could be tricked into sending the key away (see [the lethal trifecta](runtime/isolation-and-network-filter.md)).
So the two are kept apart: the agent's sandbox reaches the hosts of the tools that have no secret; the host of a tool that
has a secret is reached by the kitchen alone, when it runs that tool, with the secret in the tool's environment and nowhere
else. What the tool prints and the files it writes are masked (the value of the secret is replaced by `[secret:NAME]`)
before the cook reads them.

## Declare a tool

`.brigade/tools.json`, read on the base branch (a change goes through a pull request):

```json
{
  "tools": [
    { "name": "npm-install", "command": ".claude/brigade/worktree-setup.sh", "hosts": ["registry.npmjs.org"] },
    { "name": "voice", "command": "tools/voice.sh", "hosts": ["api.elevenlabs.io"], "secret": "ELEVENLABS_API_KEY" },
    { "name": "screenshots", "command": "tools/shots.sh", "hosts": ["*.example.com"], "capability": "navigateur-headless" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | What a cook calls it by: lower case letters, digits, `.`, `_`, `-`; unique in the file. |
| `command` | yes | A file of the repository, relative, no `..`, with fixed arguments after it. It never goes through a shell. |
| `hosts` | yes | The hosts the tool reaches: `host`, `*.domain` or `host:port` (see [settings](reglages.md)). Nothing else is reachable. |
| `secret` | no | The NAME of the secret the tool holds (like `ELEVENLABS_API_KEY`), never its value: a value is refused. |
| `display` | no | `true` when the tool draws and needs a screen: only then does the sandbox give it one (see below). |
| `capability` | no | A capability a station must have to run the tool (`navigateur-headless`…). |

**A screen for the tool.** When the pass runs a tool that declares `"display": true`, and no other, it gives it a screen: on Linux a virtual display (`xvfb-run`, which the
station's package installs with software GL) inside the same enclosure; on a Mac the station's own session draws. Nothing names an engine, the key alone decides: a
game (scenes, shaders), a native app, a canvas or a render all get it, the project only declares its tool. The display is no way
out: no network, no more to read or write. A render that still cannot be made leaves the proof's fallback (the reason, no image): the chef's
review card says so in one line, with the tool's own reason.

An entry that is refused is reported and opens nothing; the other tools still apply.

## How the station holds its secret

The value lives on the station, never in the repository: the kitchen reads `NAME=value` lines (`#` comments, `export `
and quotes allowed) from the file named by `BRIGADE_SECRETS_FILE` in the kitchen's own environment. The agent's
environment, its worktree and its sandbox do not have it. A station that lacks a tool's secret or capability does not run
the tool: the ticket goes to a station that has it, or the ticket says once what is missing.

## How a cook calls a tool

From its worktree: (the cook's prompt gives the command with its absolute path, in any project)

```
node <brigade>/runtime/src/tools/ask.ts <tool> [argument…]
```

For a tool that holds a secret, the command leaves a request in the worktree; the kitchen reads the declaration and the command from the **base branch**
(a cook that edited the script would otherwise run its own code with the secret), runs the tool outside the sandbox with
the tool's hosts only, and answers. The cook gets the tool's output; the files the tool wrote into `$BRIGADE_WORKTREE` are
created in the worktree by the cook's own command (regular files only, never a link). The tool's files then travel with the
delivery like any other file the cook wrote: they carry no secret.

A tool **without a secret** is never run by the kitchen, whatever its `capability` (the capability only decides which
station takes the ticket, not where the tool runs). `ask.ts` runs it itself, in the cook's own sandbox, from its worktree:
the sandbox reaches the tool's hosts, and the tool sees the cook's own files. So `capture` and `drive` render the `app/`
of the cook's worktree, **the cook's change**, and write where the cook runs them. The kitchen answers such a request with a
refusal; the cook's code never runs with a secret. A tool that declares `"display": true` is the exception: the cook's sandbox has no X socket and no `/tmp` to write, so `ask.ts` hands it to the kitchen, which runs it on the cook's worktree in the same enclosure and virtual screen as the pass's proof (no network, no secret), so a render that needs a window (a game scene) is drawn in the worktree and the cook commits the images. `worktree-setup.sh` installs the browser of `capture` and `drive`
(`scripts/capture-ecran`) in the worktree, so they need nothing from the kitchen's install.

## Write a proof tool

A review's `proof` names a tool of this file (`capture` for screens). How the pass calls it (its arguments, the base and the head, the output folder), what it writes (PNG files, `no-display.txt`; never `review.json`, which the pass writes) and the format of `.brigade/tools.json` for it are in one text, [`agents/kitchen/proof-tool.md`](../agents/kitchen/proof-tool.md). It is the text the kitchen puts in the prompt of every cook, in any project, and of the pass: this page holds no copy of it. The project's worktree setup prepares the proof's folder, and nothing else does: Brigade installs no dependency for a proof tool.
