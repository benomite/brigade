# The three levels of settings

Brigade has three places for a setting, and each setting lives at exactly one of them. The level
is written next to each setting in the app (`app/src/vue/levels.js`, ticket 1310), so you can see
where a value is kept before you change it. The three levels are named with the glossary words
([`glossary.md`](glossary.md), §7 — *level*): **project**, **this computer** and **you**.

| Level | Where it is kept | Who changes it, and how | Shared with the collaborators? |
|---|---|---|---|
| **project** | `.brigade/kitchen.json` and `.brigade/tools.json`, in the project's repository | by a pull request | yes: everyone who clones the repository gets it |
| **this computer** | the station's configuration, on that machine | the chef, on that station (`brigade <projet> station`, or the app) | no: private to the station |
| **you** | `~/.config/brigade/app.json` | the chef, in the app | no: it follows the chef, not the project |

**Nothing private goes in git.** Secrets, the paths of a machine, and what a machine decides for
itself (its cook count, its workspace folders, its capabilities, its sandbox) stay at their level.

## 1. Project settings

The kitchen reads three files of the project's repository: the two below, and the `closer` key of `.claude/brigade/projet.json`.

**They apply from the project's base branch.** The kitchen reads each file on `origin/<base branch>`, not in a
clone's working tree, and rereads it at each use. A change on any other branch (a ticket's, an epic's) does
nothing until it is merged into the base branch. **They are shown in the project's Settings** in the app, under
the level `project`, and **they change through a pull request**: edit the file, merge the pull request; nothing
is set on the box and no restart is needed.

### `.brigade/kitchen.json`

One JSON object, read by `readSettings` in `runtime/src/shared/design/review-file.ts`. Every key is optional.

| Key | Values | Default | What it does |
|---|---|---|---|
| `risk` | a list of paths, relative to the repository's root; a file is in a zone when its path starts with one of them (`runtime/src/lock/` for a folder, `runtime/src/chef-approval.ts` for a file) | `[]`: no zone | A pull request that changes a file in one of these zones is not merged by the pass: it is held for the chef's approval, who sees the change to those files. It applies to the pull requests aimed at the base branch. |
| `release` | `"chef"` or `"auto"` | `"auto"` (any other value counts as `"auto"`) | `"chef"`: an epic's pull request is held for the chef's approval over the whole pull request, not only the files in `risk`. `"auto"`: only the `risk` zones are held. |
| `design` | `"chef"` or `"auto"` | `"auto"` (any other value counts as `"chef"`, and the kitchen warns of it) | `"chef"`: the chef approves each visible change before the merge. A delivery that touches `screens` gets its proof, made by the pass with the review's tool (`capture`, declared in `.brigade/tools.json`) on a station that has its capability: `docs/captures/<n>/review.json` and its images, in a commit of their own (`refs/brigade/proof/<n>`); no cook commits them. A cook may ask the chef to choose between sketches first, and the pass holds a green design delivery for the chef. `"auto"`: none of this; the pass merges a green delivery itself. |
| `screens` | a list of paths, relative to the repository's root, matched by prefix as in `risk` | `[]` | Which files make a change visible. With `design` at `"chef"`, the pass makes the proof of a delivery that changes one of them. Empty: it makes it for every delivery (`review.json` says why when nothing changes on screen). With no station that has the tool's capability, the ticket says so, naming it, and nothing merges. |

`risk` and `screens` must be lists of strings; any other type makes the file unreadable. A key the kitchen does
not know is ignored.

**A missing file** is the defaults above: no zone, nothing held for the chef, no captures. **A file that cannot be
read** (not valid JSON, not an object, `risk` or `screens` not a list) merges nothing: the pass starts none, no
approved ticket is taken and no sketches are asked, until the file is fixed. A cook still starts.

Example:

```json
{
  "risk": ["runtime/src/lock/", ".github/"],
  "release": "chef",
  "design": "chef",
  "screens": ["app/src/vue/"]
}
```

### `.claude/brigade/projet.json`

Only its `closer` object is read at this level (`runtime/src/closer.ts`), to open the closing pass. Both keys are shown in Settings, under "Applied by the kitchen", read-only; change them by a pull request.

| Key | Values | Default | What it does |
|---|---|---|---|
| `closer.calibration` | `{ "model": "…", "effort": "…" }` | none | The model and effort of the closing issue. Without it the kitchen opens no closing pass. |
| `closer.maxRemovedLines` | a positive integer | `500` | The most lines a closing pass may remove. |

### `.brigade/tools.json`

The project's outside tools (`runtime/src/shared/tools-declaration.ts`). The network allowlist of its cooks comes from
here: the union of the `hosts` of the tools that hold no `secret`, besides Anthropic (`anthropic.com`, `claude.ai`,
`claude.com`) and GitHub (`github.com`, `githubusercontent.com`), with their subdomains. The hosts of a tool with a
`secret` are reached by the kitchen alone, when it runs that tool, never by an agent's sandbox. Settings shows the
allowlist, read-only; change it by a pull request on this file.

| Host | Meaning |
|---|---|
| `registry.npmjs.org` | that host, on ports 443 and 80 |
| `*.example.com` | `example.com` and every subdomain of it |
| `example.com:8443` | that host, on that port only (1 to 65535) |

A host has two labels at least (`*.com` is refused) and is never an address. A tool whose entry is refused opens nothing
and is reported; the other tools still apply. The file is read on the base branch. A connection to any other host is
refused. How to declare a tool, and how the kitchen runs it: [`tools.md`](tools.md).

## 2. This machine — the station's settings

Each station keeps its own settings, in its configuration line. They are not in git and no other
machine reads them. What a station decides for itself:

- **its cook cap** — how many cooks it runs at once (`cooks <N>`, or `cooks auto`);
- **its capabilities** — what the machine knows how to do (`code`, `navigateur-headless`…), and whether
  it takes the ordinary tickets (`ordinaires`, `ensemble`) — see [`runtime/README.md`](runtime/README.md);
- **its folders** — where it puts its clones and its worktrees (`BRIGADE_STATION_DIR` on a server);
- **its projects** — one line per project it serves, and whether this station is the project's main one.

These are the settings a project's files never carry.

## 3. You — the app's preferences

The app keeps its own preferences in `~/.config/brigade/app.json`, outside any repository, on each device. The app draws the
colors and writes them itself; see [`app.md`](app.md), "A project's colors".

**Kept in `app.json`:**

| Setting | Key in `app.json` | Note |
|---|---|---|
| The colors of a project (tab and accent) | `projets[].couleurs` | shown under `you` in the Settings screen (`app/src/vue/levels.js`) |
| The short label of a project's tile in the bar | `projets[].sigle` | shown under `you` in the Settings screen; absent, the app derives one from the names (`app/src/acronym.ts`) |
| The order of your projects in the bar | the order of `projets` | set by arranging the bar |
| The kitchen's state in the menu bar (Mac) or the notification area (Windows) | `barreDeMenus` | `false` hides it; absent, it is shown. Set in Settings, under `you` (`app/src/vue/levels.js`); see [`app.md`](app.md), "The kitchen's state in the menu bar and the notification area" |
| Other display preferences | none yet | the app has no theme, density or font size |

**Specific to this machine:**

| Setting | Key in `app.json` | Why |
|---|---|---|
| A project's folder on this machine | `projets[].dossier` | a path that exists on this machine only |
| Ordinary tickets and the cook limit of this machine's station | `projets[].ordinaires`, `projets[].limiteCooks` | decisions this machine makes for itself (§2) |

The app no longer reads or writes any key naming an ssh host, a list of boxes or the stations this machine plays: a file
written by an older version that still carries them is read without error, and those keys are ignored.

**A collaborator never sees your preferences.** Someone who shares a project and clones its
repository runs the app with their own `app.json` and has their own colors and order: yours never reach them, and nothing of yours reaches the project's repository.
**The project's files are not affected**: nothing in this section reads or writes them. The project's shared
settings stay in §1, and change by a pull request.
