<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/brigade-logo-sombre.svg">
    <img src="docs/logo/brigade-logo-clair.svg" alt="" height="40" align="absmiddle">
  </picture>
  brigade — You decide. The kitchen ships.
</h1>

**Brigade is a secure software factory.** You write the ticket; AI agents write the code, judge it and merge it, on your project's own code host: GitHub, or GitLab (gitlab.com). The code runs lights out, the product stays the chef's: you are the chef, called only for a product or design choice.

[![Tickets served without a human, over the last 30 days](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fbenomite.github.io%2Fbrigade%2Fautonomie.json&query=%24.figures.servedWithoutHuman.value&label=tickets%20served%20without%20a%20human)](https://benomite.github.io/brigade/autonomie.html) **[Brigade builds itself — see its live autonomy figures](https://benomite.github.io/brigade/autonomie.html)**

**Secure by construction.** Each cook is isolated to its project, behind its network filter: it works in its project's clone alone and reaches only the sites that project allows. Only text from trusted authors reaches an agent: the chef, the repository's write collaborators and the kitchen's own agents; a stranger's issue or comment is held, never read. The rule: [`docs/trusted-authors.md`](docs/trusted-authors.md).

<img src="docs/marketing/readme-demo/brigade-at-work.svg" alt="A ticket goes from queued on the rail to taken by a cook, to a pull request, to served with the pass's verdict" width="900">

The kitchen's words, once: the **chef** is you, who decides; the **second** is your product assistant, who helps you write the tickets and puts them on the **rail**, the line of your tickets from queued to served; a **cook** is an agent session, on the engine you chose, that takes one ticket in its own git worktree and creates its content, whatever the kind (code, images, sound, scenes, design), then opens its pull request; the **pass** judges that the pull request matches the ticket (gates, CI, an independent review, its own proofs) and merges it, and asks you when only you can judge, as a matter of taste.

Every change the kitchen makes is bounded, judged before it lands, and left in your repository's history, where you can read it and revert it. Everything lives in durable artifacts (issues, labels, branches, pull requests, a local journal), never in a session's memory: if a cook dies, the next one picks up the committed work.

Open source ([MIT](LICENSE)) and free. No Brigade account needed: your code host account and one engine among those Brigade supports, on which the agents run (see below). Ready to try it? Jump to **[Try it](#try-it)**. Presentation and downloads: **[benomite.github.io/brigade](https://benomite.github.io/brigade/)**. Questions, sharing and ideas: **[GitHub Discussions](https://github.com/benomite/brigade/discussions)**. To help: [contribute](CONTRIBUTING.md) or [report a bug](https://github.com/benomite/brigade/issues/new?template=bug_report.yml).

**What you need:** your code host account (GitHub, or GitLab (gitlab.com)) and one engine among those Brigade supports, remote or local: **Claude (subscription)** or **Claude (API key)**, through Claude Code, on a Mac or Linux station; **Codex**, with your ChatGPT account, or a **Model endpoint**, any API that speaks OpenAI's Responses API, hosted or served on your own machine, on a Linux station.

![The brigade app: your stations, and the cooks working on them](docs/captures/1598/accueil-stations-apres.png)

A desktop app shows it all: your projects, the rail, the cooks in flight, and a terminal where you talk with the second. On your phone, a question that is yours reaches you while you are away.

## Try it

### On a Mac (Apple silicon)

1. **Download** `Brigade-<version>-mac-arm64.dmg` from the **[releases page](https://github.com/benomite/brigade/releases/latest)**, open it and drag **Brigade** into **Applications**.
2. **Open it.** The app is not signed, so macOS asks once. Right-click **Brigade**, choose **Open**, then **Open** again. If macOS says the app is damaged, or asks for more, see **[docs/installation.md](docs/installation.md)**.
3. **The welcome.** The app opens on `Welcome` and lists what it needs: Git and the GitHub CLI (and the GitLab CLI, `glab`, once a project of yours uses GitLab), then every engine this computer offers, any one of which is enough (on a Mac, Claude (subscription) and Claude (API key)). Each row has its gesture: **Sign in with GitHub**, **Log in to Claude**, the model endpoint's address and model with **Try and save**, or, for a tool you have not installed, a link to its install page and **I installed it**. When Git, GitHub and one engine are ready, click **Continue**, or **Continue with** another engine that is ready.
4. **The demo.** The home screen offers `Try Brigade on a demo repository we create for you`. Click **Create the demo**: the app creates a small repository under your GitHub account, already set up, with one quick ticket. It shows the ticket going from `Queued` to `Taken by a cook on this computer`, `Pull request open` and `Ready to merge`. Click **Merge**: the ticket is `Served`, and that was the whole loop.
5. **Your own project.** Click **Add your own project** (or **or add your own project** from the offer), pick your repository in the list, or paste `owner/repo`, and click **add**. The page asks `Who cooks <owner/repo>?`: keep **this computer**, marked `recommended`.
6. **The setup pull request, last.** Before your own first ticket moves, brigade cooks and merges a **setup pull request** in your repository (gates, worktree setup, allowed sites). Count a while, from a few minutes to under an hour; it runs on your engine's quota. The project's page says what is awaited and from whom, and when the project is ready. Then the second asks what you want to change first, writes the ticket and puts it on the rail.

**On GitLab (gitlab.com)**: at **Add your own project**, switch to **GitLab**, click **Sign in with GitLab** if the computer holds no sign-in, and pick your project: its tickets are its GitLab issues and its deliveries merge requests; the tickets can also live on the other service. A self-hosted GitLab is not served yet; the cooks' network opens gitlab.com only for a project that uses it. The steps: [docs/installation.md](docs/installation.md#2-bis-or-a-project-on-gitlab-gitlabcom).

You need a **GitHub account** (or a gitlab.com one) and one engine (**What you need**, above). Git, `gh` and each engine of the computer are checked by the welcome; the details of each are in **[docs/installation.md](docs/installation.md)**.

**Alternative, on GitHub**: open an issue in your project and put the label `fire` on it. The setup created that label; brigade picks the model and the effort itself.

### Other platforms

- **Linux** (x64): download `brigade-<version>-linux-x64.AppImage` from the [releases page](https://github.com/benomite/brigade/releases/latest), then `chmod +x` it and run it ([details](docs/installation-linux.md)).
- **Windows** (x64): download `Brigade-<version>-windows-x64-setup.exe` from the same page and run it. When SmartScreen says "Windows protected your PC", click **More info**, then **Run anyway**.

The welcome and the steps after it are the same.

**Stations.** The machine that makes the cooks work is a station: macOS or Linux with systemd, an assumed limit; Windows and Linux without systemd are not supported as stations. What a project declares for Brigade to run it, and what is not supported: [`docs/stations-and-declarations.md`](docs/stations-and-declarations.md).

**From Claude Code**: `/plugin marketplace add benomite/brigade`, then `/plugin install brigade@brigade` (on Claude Code 2.1.275 or later, `/plugin install brigade --marketplace benomite/brigade` does both). `/brigade:start` tells what brigade is, checks `gh` and the repository you are in, and names the app download for your computer; `/brigade:ask <number>` answers on any ticket; `/brigade:ticket` writes one; `/brigade:todo` lists what waits for your decision and answers it with you. More in [`docs/plugin.md`](docs/plugin.md).

## Who approves what people see

`.brigade/kitchen.json` has two keys for the screens of a project:

- `"design": "auto" | "chef"`. A missing key is `auto`; any other value counts as `chef` and the kitchen logs it.
- `"screens": ["app/src/vue/"]`, the paths (prefixes, like `risk`) of the files that draw what people see. It matters only in `chef`; there, a missing or empty list means every delivery needs captures.

| | `auto` (the default) | `chef` |
|---|---|---|
| Who decides a visible change | the pass, alone | the chef, in the app, after the CI and the pass |
| Proof (`docs/captures/<ticket>/review.json` and its PNG files) | not asked | made by the pass, with the review's tool, for each delivery that touches `screens`; never by a cook. With no station that has the tool's capability, the ticket says so and nothing merges |
| A choice between layouts | a cook decides, or asks a text question | a cook draws 2 or 3 sketches, and the chef picks one (or asks for others) before any code |
| What the chef sees | nothing new | the review screen (before and after, side by side) or the sketch screen; they approve, send back with words, or choose |
| An epic | merges as before | reviewed once, on its final PR; its children need no captures |

The kitchen merges, the app never does: an approval merges only the delivery the chef saw, and a delivery that changed since goes back to the pass and is asked again. The rules are in [`docs/runtime/README.md`](docs/runtime/README.md), the screens in [`docs/app.md`](docs/app.md), the whole design in [the spec](docs/superpowers/specs/2026-11-29-app-design-and-review-design.md).

## How the kitchen writes code

On every project, the code a cook writes is its own documentation: every line, function and object says what it does and is the example the next code copies. By default, a cook writes no comments (a needed comment means a missing name, type or split) and never leaves commented-out code, gives things names that say what they do, reuses an existing use instead of writing a second one, and deletes dead or outdated code. The pass sends back a delivery that adds a comment, commented-out code, an unreached export or a second implementation, naming the place, and the closer's periodic pass deletes the dead and outdated code it finds. It holds for any language and any code host. A project whose own written conventions (its `CLAUDE.md`, its project sheet) say otherwise keeps them: the kitchen follows the project. The rule is one text, [`agents/kitchen/self-documenting-code.md`](agents/kitchen/self-documenting-code.md), told to every cook and to the pass.

## Direction

Brigade is a software factory for solo developers and small teams: you decide the product, and the kitchen ships it on its own. The watchword is autonomy: every step a human still has to take, when it is not a product or design decision, is a gap to close. That includes reading the code: the kitchen judges its own deliveries.

### Next milestones

1. **Any engine.** The cooks, the pass and the manager run on any LLM (a subscription, an API key or an open model), with the same safeguards. A factory tied to one vendor is worth no more than that vendor's own app.
2. **Judging without relying on the cook.** The pass judges each delivery on scenarios the cook never saw, so the kitchen can be trusted to merge alone.
3. **Flow.** Most tickets go from taken to merged in ten minutes or less: review rounds are bounded, and a card reaches you only for an open product or design decision.
4. **From an idea to a first product.** The kitchen starts a project from a brief and ships a first useful version, not only its upkeep.
5. **Cooking while your computer sleeps.** Stations in the cloud, last.

### Out of scope

- Weakening a safeguard (sandbox, network filter, trusted text only) to gain speed or an engine.
- A workflow language or a graph engine on top of the kitchen: the rail, the cooks and the pass stay the only circuit.
- Large organizations: many teams, approval chains.

The full vision is in [`docs/superpowers/specs/2026-11-07-vision.md`](docs/superpowers/specs/2026-11-07-vision.md).

## Where to read next

- [`docs/index.md`](docs/index.md) — the documentation index, organized by what you want to do.
- [`docs/limites-du-cook.md`](docs/limites-du-cook.md) — what a cook may and may not do.
- [`docs/tutoriels/installer-sur-mac.md`](docs/tutoriels/installer-sur-mac.md) — tutorial: install brigade on a Mac.
- [`docs/installation-linux.md`](docs/installation-linux.md) — install brigade on Linux x64 (AppImage).
- [`docs/tutoriels/premier-projet.md`](docs/tutoriels/premier-projet.md) — tutorial: add a first project and cook its first ticket.
- [`docs/tutoriels/erreur-de-production-a-ticket-corrige.md`](docs/tutoriels/erreur-de-production-a-ticket-corrige.md) — tutorial: from a production error in Sentry to a fixed ticket.
- [`docs/app.md`](docs/app.md) — the app, screen by screen.
- [`docs/runtime/README.md`](docs/runtime/README.md) — the runtime (station, rail, pass): index of its pages.
- [`docs/glossary.md`](docs/glossary.md) — the word for each object (*cook*, *rail*, *station*, *pass*…).

## For contributors

On a project brigade runs in open source, a contributor who has no write access can:

- **Open a pull request** from a fork. The kitchen reviews it and runs the project's gates on it, without the project's secrets, and posts the verdict on the PR. The kitchen never merges it: a human with the `review` role merges it.
- **Open an issue.** Planned: the manager proposes a triage, and the project's `product` human answers before anything is cooked.
- **Run a station from a fork, and claim a ticket.** The project's `chef` can refuse any contributor station in its settings: a refused station claims no ticket.

Which tickets the kitchen takes — only those of the repository's writers, or labelled `accepted` by one — is in [`docs/runtime/README.md`](docs/runtime/README.md#on-github).

## Contributing and project files

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — how to propose a change.
- [`CHANGELOG.md`](CHANGELOG.md) — what changed, release by release.
- [`LICENSE`](LICENSE) — MIT.

The code, the docs and the issues are in English; the dialogue with the agents is in French.
