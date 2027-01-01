# Install brigade and cook your first ticket

This guide takes you from nothing to a first ticket of **your own project**, cooked and delivered
as a pull request. You need nothing but this page. The words (*cook*, *rail*, *station*, *pass*,
*served*…) are those of [`glossary.md`](glossary.md).

> **Status.** Every command, menu name and screen text below was checked against the code, but the
> path has **not** been replayed end to end on a clean machine by a person: if a screen differs,
> trust the screen, and open an issue on [benomite/brigade](https://github.com/benomite/brigade).

## What you need

| What | Why |
|---|---|
| **A GitHub account**, and a repository you can push to and merge in. For a first run, use a **throwaway repository** with a `README.md` on its default branch. Or, for a project on GitLab, **a gitlab.com account** and a project you can push to and merge in (Developer or above) | the cooks push branches there; the pass merges there |
| **One engine** among those Brigade supports: **Claude (subscription)** or **Claude (API key)**, through Claude Code; **Codex**, with your ChatGPT account; or a **Model endpoint**, any API that speaks OpenAI's Responses API, hosted or served on your own machine | every cook, judgment and review runs on it. The welcome lists every engine this computer offers, and any one that is ready lets you go on. Claude (API key) reads its key from the file `BRIGADE_ANTHROPIC_API_KEY_FILE` names, never from `ANTHROPIC_API_KEY`: the station refuses to start if `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set in its environment |
| **Your own computer**: a Mac (Apple silicon, M1 or newer) | it runs the app, and the station that makes the cooks work. A Windows PC (64-bit x64) runs the app, and can be a station that serves the second (`installer-station.ps1`, no cook there) |
| **`git`, `gh` (the GitHub CLI), and the CLI of your engine** (`claude` for Claude, `codex` for Codex and a model endpoint) on that machine; **`glab` (the GitLab CLI)** too if a project uses GitLab | the app finds them through your shell's `PATH` |

**Codex is your only engine** (a ChatGPT subscription, no Claude)? You need neither the Max subscription nor `claude`: see
"Cooking on Codex" at the end of this page.

Not covered: Intel Macs, 32-bit or ARM Windows. Linux: [`installation-linux.md`](installation-linux.md).

**Stations.** The machine that makes the cooks work is a **station**, and Brigade's stations are macOS, Linux with systemd and Windows, as an assumed limit; Linux without systemd is not supported as a station. See [`stations-and-declarations.md`](stations-and-declarations.md), which also lists what a project declares.

## Get the packages

Everything is on the **[releases page](https://github.com/benomite/brigade/releases/latest)**. Take the
most recent release named **“Brigade `<version>`”** (tag `app-v<version>`) — the one marked
“Latest”: its files are `Brigade-<version>-mac-arm64.dmg` and
`Brigade-<version>-windows-x64-setup.exe`. The builds are **unsigned**, so your system warns you the
first time you open one; the steps are below.

## On a Mac

1. **Download** `Brigade-<version>-mac-arm64.dmg` from the releases page.
2. **Install it**: open the `.dmg`, drag **Brigade** into **Applications**.
3. **Install the tools**, if you do not have them: `git`, `gh` (<https://cli.github.com>) and
   `claude`. Log in to Claude with your Max account: run `claude` once in Terminal and follow its
   login. You do not need `node` or `npm`.
4. **Open it the first time.** Gatekeeper blocks it, because the build is unsigned. In
   **Applications**, **right-click Brigade, choose Open, then Open again**. On **macOS 15 and
   later**, also open **System Settings > Privacy & Security** and click **Open Anyway**. It opens
   normally afterwards.
   **If macOS says Brigade is “damaged and can't be opened. You should move it to the Trash”**, the
   app is not damaged: Gatekeeper is refusing a download it has put in quarantine. Do not move it to
   the Trash. Open **Terminal** and run `xattr -dr com.apple.quarantine /Applications/Brigade.app`,
   then open Brigade again.
5. Go to [Your first ticket](#your-first-ticket).

The app updates itself. When a newer version is out, a line at the top of the app says so and
downloads it: once it is downloaded, click **Update now**, or it installs at the next launch. If it
cannot update itself, the line gives a **Download** link to the package for your computer: install
it over the old one.

## On Windows

1. **Download** `Brigade-<version>-windows-x64-setup.exe` from the releases page.
2. **Install the tools**, if you do not have them: **Git for Windows**
   (<https://git-scm.com/downloads>; the app opens its `bash` in its terminals, and `claude` asks for
   it), `gh` (<https://cli.github.com>) and `claude`. Log in to Claude with your Max account: run
   `claude` once and follow its login. You do not need `node` or `npm`.
3. **Run the installer.** The build is unsigned, so Windows **SmartScreen** warns about an unknown
   app (“Windows protected your PC”): click **More info**, then **Run anyway**. It installs for
   your account only, with no administrator rights, and adds **Brigade** to the Start menu.
4. **Open Brigade** from the Start menu.
5. Go to [Your first ticket](#your-first-ticket).

## Your first ticket

Same on Mac and Windows, up to the station: only a Mac cooks (step 3), Windows is not a station. **This computer is the
station**: the app starts it under your account, with your `gh` and your `claude`.

### 1. Open the app: the first-run screen

With no project yet, the app opens on a first-run screen: `Welcome to brigade. Add the first project its kitchen will
cook.`, then your GitHub account. You never type your GitHub login: the app reads the account this computer's `gh` is
connected to and says `Connected to GitHub as <login>.` Below it, one field, **The project to work on** (`owner/repo`),
and a button **open this project**. Nothing is prefilled.

**Connect GitHub, if the screen asks.** With no account connected, it shows one button, **connect to GitHub**. The app
runs `gh auth login --web` and shows `Type the code ABCD-1234 on the GitHub page that opened in your browser.` (`open
the GitHub page again` reopens it). Type the code, authorize, and the screen says which account is connected.
**switch GitHub account**, a small link under the account, does the same with another account, and the account is read again afterwards.

### 2. Connect your project

Type your repository as `owner/repo` (a bare name is completed with the connected account; a
`https://github.com/…` address works too), then click **open this project**. Or click **pick one of your repositories
instead** (the **+** of the bar does the same): **Add a project** lists your repositories, most recently pushed first,
and one click on yours opens it.

**You see**: `Cloning owner/repo into <folder> — 40%.` Then the project appears in the icon bar and
its **space** opens, with the tabs **Rail** and **Cooks**.

### 2 bis. Or a project on GitLab (gitlab.com)

On the same screen, the switch **GitHub | GitLab** at the top picks the service; GitHub is the default and the steps above are unchanged.
Brigade serves **gitlab.com only**: a self-hosted GitLab is not served yet.

1. **Install `glab`**, the GitLab CLI (<https://gitlab.com/gitlab-org/cli>), next to `git` and `claude`. The welcome lists it as a
   row **GitLab** once a project of yours uses GitLab, with **get the GitLab CLI** when it is missing.
2. **Pick GitLab.** If this computer holds no GitLab sign-in, the screen shows **Sign in with GitLab**: the app runs
   `glab auth login` and opens a gitlab.com page; accept brigade there (`open the GitLab page again` reopens it). From a terminal:
   `glab auth login --hostname gitlab.com`. GitHub is never asked of a project that has nothing on GitHub.
3. **Choose the project.** The list shows your gitlab.com projects; or paste a link or `group/subgroup/project`. One click clones it
   with your computer's git, which the app signs in to gitlab.com for you. **By default the tickets follow the code**: GitLab issues
   and merge requests of the same project.
4. **Tickets and code apart** (optional): the quiet button **tickets on the other service…** under the list. Pick the code project
   first, then the project where the tickets live, on the other service, signing in to that service if needed. A project with tickets
   on GitHub and code on GitLab, or the reverse, is a *mixed* project. The kitchen closes its tickets itself after the merge, since
   `Closes #N` closes nothing across services.
5. **Set up for Brigade.** The setup creates the labels (`fire`, `ready`…) on the tickets' project and opens a **setup merge
   request**, merged like a pull request. The project's row shows a chip `GitLab · tickets and code`, or two chips (`Tickets`,
   `Code`) when mixed.

What changes after that: your tickets are GitLab issues, with the label `fire` to start one; a delivery is a **merge request**, its
checks are the project's **pipelines** (a project with no `.gitlab-ci.yml` has no checks); a ticket's dependencies are `Depends on #N`
lines in its body, since GitLab's free tier has no "blocked by" link; the app gives the station the token of your `glab` as its own
secret, never to an agent. The cooks' network opens `gitlab.com` (API, git, job logs) only for a project that uses GitLab: GitHub
stays open to all. Who is trusted: the owner and the members at Developer or above ([`trusted-authors.md`](trusted-authors.md); the
gestures of each service: [`seams.md`](seams.md)).

### 3. Choose the station

The project's page asks `Who cooks <owner/repo>?`. Click **this computer**: the project's line is
written into this computer's kitchen, which cooks it. Only a Mac cooks, with its sandbox and a
recent Claude Code; when this computer cannot, the page says why in one sentence. Every station of
your account that is online is offered too, by its name: one click asks it, it clones the repository
and adds the project's line itself, and within a minute the Stations tab says `Cooked by <station> · online`.
A station that cannot take the project (its engine is not one the project allows, it cannot read the
repository) is shown with its reason instead.

**Add a server**, under the choices, shows one line to paste in a terminal on an always-on server,
with **copy** ([`installation-station.md`](installation-station.md)). The same **Add a server** is on
every project's **Stations** tab, under its top line and under its `Who cooks <project>?` choice.

### 4. Create the ticket

On GitHub (or, on GitLab, in the project's Issues), open a new issue in your repository, something small (title `Add a CONTRIBUTING.md`,
body `Create a CONTRIBUTING.md with a three-line "how to propose a change" section.`), and put the
label **`fire`** on it. If the label list does not offer `fire`, create a label named `fire`
yourself on GitHub, then put it on the issue.

**You see**: within a minute or so, the ticket as a card in the **Rail** tab.

### 5. Watch the cook

The card moves to **Taken**, with the cook's name. Open **Cooks** to see the ticket in flight; a
click on the card opens its sheet. The cook works in its own worktree, pushes a branch and opens a
pull request.

**You see**: the card leaves **Taken** for **Pass** once the pull request is open.

### 6. The pass, and the PR

The pass runs the gates and a review on the pull request and writes its verdict on the issue. A
green delivery is merged by the pass itself. A delivery the kitchen parks for you waits in **TODO**.

**You see**: the card in **Served**, the pull request merged, the issue closed, and `served 24 h` on
the project's tile. That is your first ticket, cooked.

## Cooking on Codex

With a ChatGPT subscription and no Claude, the station cooks on Codex: same rail, same pass, same screens, and the delivery sheet says
which engine cooked. Step by step:

1. **Install the Codex CLI** (`npm install -g @openai/codex`) and sign in once, in a terminal: `codex login` (your ChatGPT account).
   Check: `codex login status` exits 0.
2. **Open the app.** Its welcome lists **Git**, **GitHub**, then every engine this computer offers: with Codex ready, click
   **Continue with Codex** (or **Continue**, when Codex is already the station's engine); it becomes the station's engine, and no
   step asks for Claude Code (setup, project opening, checks). The app's station settings change it later; or put
   `{"engine":"codex"}` in `station-reglages.json` next to the app's configuration file.
3. **Codex not ready on the welcome**: `Not signed in` means step 1's sign-in is missing.
4. **Create your ticket** (steps 2 to 6 above, unchanged): it is cooked by Codex, judged by the pass, and delivered.

Codex cooks only where its three safeguards (isolation, network filter, trusted text only) are all supplied: **today a Linux station**.
On a Mac or Windows PC the station refuses to cook on Codex and says which safeguard is missing; to cook on Codex, install a server
station ([`installation-station.md`](installation-station.md), "Cooking on Codex").

## Troubleshooting

- **The form refuses what you typed**: type the repository as `owner/repo`.
- **The station refuses to start because `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set**:
  remove the variable (and from your shell profile), reopen the app.
- **Claude**: `claude auth status` should answer `"loggedIn": true`; if not, run `claude auth login`
  with your **Max** account. A station showing `Max connection lost` cooks nothing until you click
  **log in**; the kitchen then resumes within the minute.
- **Codex**: `codex login status` should exit 0; if not, run `codex login` (ChatGPT account).
- **GitHub**: `gh auth status`; if not logged in, `gh auth login` or the app's first-run button.
  `The GitHub CLI (gh) is not installed…` → <https://cli.github.com> (**get the GitHub CLI**);
  `Git is not installed…` → <https://git-scm.com/downloads> (**get Git**); reopen the app afterwards.
  `GitHub denies <you> access to <owner/repo>…` → you are not a collaborator, or the name is wrong.
- **GitLab**: `glab auth status`; if not signed in, `glab auth login --hostname gitlab.com` or the app's **Sign in with GitLab**. `glab` missing → <https://gitlab.com/gitlab-org/cli> (**get the GitLab CLI**), then reopen the app.
- **Nothing happens after the label**: check that the app is still open.

## Going further

Every screen: [`app.md`](app.md); the same walkthrough in more detail:
[`tutoriels/premier-projet.md`](tutoriels/premier-projet.md); the runtime: [`runtime/`](runtime/README.md).
