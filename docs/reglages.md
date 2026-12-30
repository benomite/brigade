# The three levels of settings

Brigade has three places for a setting, and each setting lives at exactly one of them. The level
is written next to each setting in the app (`app/src/vue/levels/levels.js`, ticket 1310), so you can see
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

One JSON object, read by `readSettings` in `runtime/src/shared/design/review-file.ts`. Its one key to write is `reviews`: a list of reviews, in the words of [the glossary](glossary.md) (a **review** is files, a proof and a judge). A review says: when a pull request changes these files, this proof is made, and this judge decides.

| Key of a review | Values | Default | What it does |
|---|---|---|---|
| `paths` | a list of paths, relative to the repository's root; a file is covered when its path starts with one of them (`runtime/src/lock/` for a folder, `runtime/src/design/chef-approval.ts` for a file) | required | The files the review covers. A pull request that changes one of them gets the review. An empty list covers every file. |
| `proof` | the name of a tool declared in `.brigade/tools.json` (`"capture"`), or `null` | `null` | What is shown to the judge besides the change. With a tool, the pass makes the proof itself with that tool, on a station that has its capability: for `capture`, `docs/captures/<n>/review.json` and its images, in a commit of their own (`refs/brigade/proof/<n>`); no cook commits them. With no station that has the capability, the ticket says so, naming it, and nothing merges. `null`: the judge sees the change alone. |
| `judge` | `"chef"`, `"pass"`, or the login of a human of the project on the code host | `"chef"` | Who decides. `"chef"`: the delivery is held for the chef's approval, on one card. A login: the same card goes to that human (*Awaiting others* for the chef). `"pass"`: the pass decides alone and the delivery merges when green. |
| `reference` | a path, relative to the repository's root | none | The image the proof is shown next to, so the judge sees the proof against what it should look like. |
| `epic` | `true` or `false` | `false` | `true`: the review covers an epic's pull request as a whole (any file), not the pull requests of its tickets. |

**`engines`** (optional): a list of engine ids (`ENGINES` in `runtime/src/engine/engines.ts`) allowed to read the project's code. No agent of the project (cook, pass, manager, supervisor, closer) starts on another engine, the station's fallback engine included: a project that allows the fallback alone is cooked on it; with no allowed engine, or every allowed one out of quota, its agents wait and `en-service` says why. Without the key, any engine may be used. A value that is not a list of known engine ids stops the project's agents and says what is wrong; it never means "any engine". Shown in the project's Settings as the row `engines`.

`reviews` must be a list of such objects; any other shape, or a `judge` that is not `"chef"`, `"pass"` or a login, makes the file unreadable. A key the kitchen does not know is ignored. The reviews are shown in the project's Settings, under the level `project`.

**A review with a proof tool whose judge is `"chef"` does not wait for the chef.** When the pass approves such a delivery and its proof was made (the before and after images exist), the kitchen merges it, then posts on the ticket a comment that starts with `To look at: PR #<n> merged`, shows the before and after images, and ends with the marker `<!-- brigade:look pr=<n> images=<hash of the captures> -->`, and sets the label `look:chef`: a mark to look at, which blocks nothing. The rule holds on any project. Still waiting for their judge, as before: a delivery whose proof was not made (it is repaired first), an epic's release review (`epic: true`), a review judged by a login other than `"chef"`, and a delivery that also touches such a zone. Sketches still ask the chef before the work.

**A review sent to a human judge carries a before/after diagram and one question.** For every review whose `judge` is not `"pass"`, of any kind, the pass writes a ```` ```diagram ```` block in its answer (`agents/kitchen/pass.md`): at most six parts, before and after together, and the links between them, the same parts on both sides so that only what the delivery adds, removes or changes stands out, never its size; each part named by what it is for the judge (who, what data, which way out), never by a file, each changed part marked `added`, `removed` or `changed` and naming the files of the delivery it stands for, shown only in the full text; and the one question the judge answers, in one plain sentence, with the pass's recommended answer and one line of why first, then the other answers. The format is read in `runtime/src/shared/design/diagram.ts` and has no case for a project, an engine or a language. The kitchen keeps it with the review request, as the marker `<!-- brigade:review-diagram … -->` (`runtime/src/design/chef-approval.ts`), and the app draws it with no network and no outside resource (the review card of [app.md](app.md)). A diagram outside the limits (`runtime/src/shared/design/limits.ts`), with more parts, with a part named by a file, or unreadable is refused: the card shows the review's text as before and says why. The full text of the review stays. When the pass names a leg on its `TRIFECTA:` line, the diagram is that leg's: before and after, the agent, the private data it reaches, the text that reaches it (trusted or not) and its ways out, each a part linked to the agent, the part of the reopened leg marked as changed; its one question asks whether that leg may open. It is the same format, and says nothing of a project, a code host or a language.

**A risk zone judged by `"chef"` waits for the chef only when it touches a leg of the lethal trifecta.** A risk zone is a review with `proof: null`. The pass ends its answer with a `TRIFECTA:` line (`agents/kitchen/pass.md`, read by `parseTrifecta` in `runtime/src/kitchen/final-answer.ts`): `TRIFECTA: none` when the delivery opens no new way out (network, host, upload), lets no new untrusted text reach an agent and switches off no safeguard; otherwise the leg and what opens it, in one line. With `none`, the kitchen merges the approved delivery, comments `To look at: PR #<n> merged: it touches a risk zone (<files>), and the pass found it reopens no leg of the lethal trifecta…` with the marker `<!-- brigade:look pr=<n> images=none -->` (the screens' hash when it changes screens too), and sets `look:chef`. Any other line, a doubt, or no line at all, and the delivery waits for the chef: its card says `it touches a risk zone (<files>) and a leg of the lethal trifecta (<the pass's line>)`. The rule is the same on every project: the only files it reads are those of the project's own reviews.

#### Stations that may cook the project

`"stations": {"names": ["<station name>"], "traits": ["<trait>"]}` (`stationRule`, `runtime/src/stations/stations-rule.ts`). A station may cook the project if its name is in `names`, or if it carries every trait in `traits`. A station declares its traits in its settings file (`BRIGADE_STATION_SETTINGS`), as `"traits": ["…"]`: free words (a region, whose machine it is), Brigade recognises none. No `stations` key: any station cooks the project. A station that may not cook it starts no agent of the project and reports `station-not-allowed` in `en-service`, with a reason naming the rule, its name and its traits. A malformed `stations` value (not an object, `names` or `traits` not lists of words, neither listed) is refused the same way, with what is wrong: it never means "any station". It is shown in the project's Settings as the `stations` row.

**A missing file** is no review: nothing held for the chef, no captures. **A file that cannot be read** (not valid JSON, not an object, `reviews` malformed) merges nothing: the pass starts none, no approved ticket is taken and no sketches are asked, until the file is fixed. No agent starts and no ticket is taken until it is fixed.

Example, which is Brigade's own file in short:

```json
{
  "reviews": [
    { "paths": ["runtime/src/lock/", ".github/"], "proof": null, "judge": "chef" },
    { "paths": ["app/src/vue/"], "proof": "capture", "judge": "chef" }
  ]
}
```

The first review holds for the chef every pull request that changes a file of its paths. The second makes the captures of a delivery that changes a screen and holds it for the chef too.

**The old keys are translated on read.** A file written before `reviews` still works: the kitchen reads the old keys as reviews, and adds them after the ones `reviews` lists. Write `reviews` in a new file; nothing else needs to change in an old one.

| Old key | Read as |
|---|---|
| `risk`: a list of paths | one review: those `paths`, `proof` `null`, `judge` `"chef"` |
| `release`: `"chef"` | one review: `paths` empty, `proof` `null`, `judge` `"chef"`, `epic` `true`. `"auto"` or missing: none |
| `design`: `"chef"` | one review: the `paths` of `screens`, `proof` `"captures"` (the tool `capture`), `judge` `"chef"`. `"auto"` or missing: none. Any other value counts as `"chef"`, and the kitchen warns of it |
| `screens`: a list of paths | the `paths` of the review that `design` gives; alone it does nothing. `design` with no `screens` covers every file |

`risk` and `screens` must still be lists of strings, or the file is unreadable.

### `.claude/brigade/projet.json`

Two keys are read at this level: `closer` (`runtime/src/closing/closer.ts`), to open the closing pass, and `generatedFiles`. The `closer` keys are shown in Settings, under "Applied by the kitchen", read-only; change them by a pull request.

| Key | Values | Default | What it does |
|---|---|---|---|
| `closer.calibration` | `{ "model": "…", "effort": "…" }` | none | The model and effort of the closing issue. Without it the kitchen opens no closing pass. |
| `closer.maxRemovedLines` | a positive integer | `500` | The most lines a closing pass may remove. |
| `generatedFiles` | a list of globs from the repository root (`**/*.uid`, `gen/**`) | none | The files a tool generates (and the kitchen commits for a cook) that the chef's approval leaves out (`runtime/src/shared/generated-files.ts`), read on the base branch. Without it, every changed file is in the approval. An entry that is not a glob from the root (not a string, empty, starting with `/` or `!`, with `..`) is refused with its reason in the kitchen's log, and counts for nothing. |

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
- **its traits** — `"traits": ["…"]` in its settings file (`BRIGADE_STATION_SETTINGS`): the words a project's `stations` rule may ask for;
- **its folders** — where it puts its clones and its worktrees (`BRIGADE_STATION_DIR` on a server);
- **its projects** — one line per project it serves, and whether this station is the project's main one.

These are the settings a project's files never carry.

## 3. You — the app's preferences

The app keeps its own preferences in `~/.config/brigade/app.json`, outside any repository, on each device. The app draws the
colors and writes them itself; see [`app.md`](app.md), "A project's colors".

**Kept in `app.json`:**

| Setting | Key in `app.json` | Note |
|---|---|---|
| The colors of a project (tab and accent) | `projets[].couleurs` | shown under `you` in the Settings screen (`app/src/vue/levels/levels.js`) |
| The short label of a project's tile in the bar | `projets[].sigle` | shown under `you` in the Settings screen; absent, the app derives one from the names (`app/src/acronym.ts`) |
| The order of your projects in the bar | the order of `projets` | set by arranging the bar |
| The kitchen's state in the menu bar (Mac) or the notification area (Windows) | `barreDeMenus` | `false` hides it; absent, it is shown. Set in Settings, under `you` (`app/src/vue/levels/levels.js`); see [`app.md`](app.md), "The kitchen's state in the menu bar and the notification area" |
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
