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
| **A GitHub account**, and a repository you can push to and merge in. For a first run, use a **throwaway repository** with a `README.md` on its default branch | the cooks push branches there; the pass merges there |
| **A Claude Max subscription** | every cook, judgment and review runs on your Max session. **An API key does not fit**: the station refuses to start if `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` is set in its environment |
| **Your own computer**: a Mac (Apple silicon, M1 or newer) or a Windows PC (64-bit x64) | it runs the app, and the station that makes the cooks work |
| **`git`, `gh` (the GitHub CLI) and `claude` (Claude Code)** on that machine | the app finds them through your shell's `PATH` |

**Codex is your only engine** (a ChatGPT subscription, no Claude)? You need neither the Max subscription nor `claude`: see
"Cooking on Codex" at the end of this page.

Not covered: Intel Macs, 32-bit or ARM Windows. Linux: [`installation-linux.md`](installation-linux.md).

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

Same on Mac and Windows, up to the station: only a Mac cooks (step 3). **This computer is the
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

### 3. Choose the station

The project's page asks `Who cooks <owner/repo>?`. Click **this computer**: the project's line is
written into this computer's kitchen, which cooks it. Only a Mac cooks, with its sandbox and a
recent Claude Code; when this computer cannot, the page says why in one sentence.

**Add a server**, under the choices, shows one line to paste in a terminal on an always-on server,
with **copy** ([`installation-station.md`](installation-station.md)). The same **Add a server** is on
every project's **Stations** tab, under its top line and under its `Who cooks <project>?` choice.

### 4. Create the ticket

On GitHub, open a new issue in your repository, something small (title `Add a CONTRIBUTING.md`,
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
2. **Choose Codex as the station's engine**: in the app's station settings, pick the engine **Codex**; or put `{"engine":"codex"}` in
   `station-reglages.json` next to the app's configuration file.
3. **Open the app.** Its first-run screen now lists **Git**, **GitHub** and **Codex**: it does not ask for Claude Code, on any step
   (setup, project opening, checks). `Codex is not logged in on this computer` means step 1's sign-in is missing.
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
- **Nothing happens after the label**: check that the app is still open.

## Going further

Every screen: [`app.md`](app.md); the same walkthrough in more detail:
[`tutoriels/premier-projet.md`](tutoriels/premier-projet.md); the runtime: [`runtime/`](runtime/README.md).
