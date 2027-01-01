# Installing a brigade station on a server

**A station is installed once per machine, then projects are added to it.** This guide installs a
server's station, from the command to the running station. It talks about no project: a
project is not an installation, it is a line in a station's configuration, and it is added
later, from the app.

On a Mac, the same command installs the station under your account, so that it runs even when the
app is closed: see "On a Mac", at the end. A Windows PC is a station too, installed by `installer-station.ps1` (see [`runtime/README.md`](runtime/README.md)).

Once the station is installed and logged in, it runs a project's second for the projects it serves, with the same role as the computer's Second tab, even with the computer off: `/usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/commands/second.ts <project>` ([`runtime/README.md`](runtime/README.md#running-a-projects-second-on-the-station)).

**You can get help.** Paste this guide into an assistant (Claude, for example) and
ask it to walk you through step by step: everything it needs to know is here, and there is only
one command to type.

## What you need

Brigade's stations are macOS and Linux with systemd, an assumed limit: see [`stations-and-declarations.md`](stations-and-declarations.md) for what is not supported.

| | |
|---|---|
| **A Debian server** | Debian 12 or newer (or a derivative, Ubuntu included), on `amd64` or `arm64`, with systemd — not a container. It is always on: it is what will make the cooks work. |
| **Root access, once** | `sudo`, or a root session. It is for the installation only: the station's day-to-day life will never need it again. |
| **The network** | the server reaches GitHub and its distribution's package repositories. |
| **A local disk** | `/var/lib` is neither on `nfs` nor on `cifs` (`df -T /var/lib`): each project's lock depends on it. |

| **Your GitHub account** | for the GitHub connection, at the end of the command, only once: a code to type on a GitHub page. It is the account the station reads and pushes with. |
| **Your Claude Max subscription** | for the Max connection, by hand, only once: a link to open in your browser, a code to copy back. **Or a ChatGPT subscription, if Codex is your only engine**: see "Cooking on Codex" below, where nothing asks for Claude. |

## 1. The command

On the server, paste:

```sh
curl -fsSL https://github.com/benomite/brigade/releases/download/station/installer-station.sh | sh
```

That is all: it is the same command on a Mac. Under an ordinary account, it runs its root steps
through `sudo`, which may ask your password; in a root session, it needs none. Without `curl`, the
same with `wget -qO-` in place of `curl -fsSL`. (`… | sudo sh` works too.)

The command downloads the `brigade-station` package of the latest published version, hands it to
`apt` — which installs what it depends on (`git`, `gh`, `bubblewrap`, and `xvfb` for the screens a proof tool draws…) —, waits for the station
to start, then does the **GitHub connection** (step 2); the **Max connection** is done by hand (step 2). Allow one to two
minutes, plus the time to log in. Nothing is left to edit by hand afterwards: no drop-in, no
environment file.

## 2. What you should see

The command shows the service's state, then two lines:

```
● brigade-station.service - brigade — la station de cette machine (tous ses projets)
     Loaded: loaded (…/brigade-station.service; enabled; …)
     Active: active (running) since …

brigade : station installée et active — <version>
brigade : tout ce qu'elle demande au système vient avec son paquet : sa vie courante ne demande aucune commande root
```

**`active (running)`: the station is installed.** It runs the kitchen (`runtime/src/kitchen/main.ts`), it
will restart with the machine, and it waits for its projects: one line each in
`/var/lib/brigade/kitchen/projects` ([`runtime/README.md`](runtime/README.md#declaring-a-project)), which it writes
itself when the app's `Who cooks <project>?` chooses it.

### The GitHub connection

The command first connects the station's `brigade` account to GitHub: `gh auth login --web`, under
that account. `gh` shows a one-time code and the address `https://github.com/login/device`: open it
in your browser (on any machine), type the code, and authorize. Then `gh auth setup-git`, so that
`git` reads and pushes through it. Already connected — a rerun —, it is not redone.

### The Max connection

The command no longer does the Max connection: do it by hand, once, under the station's account:

```sh
sudo -u brigade -H claude setup-token
```

`claude` shows a link: open it in your browser, log in with your Max subscription account, authorize
Claude Code, and paste the code it gives into the terminal. It prints a long-lived token: store it
for the station, alone in the file, and tell the unit where it is:

```sh
sudo install -d -m 755 /etc/brigade
sudo install -m 600 -o brigade /dev/stdin /etc/brigade/claude-token      # paste the token, then Ctrl-D
echo BRIGADE_CLAUDE_TOKEN_FILE=/etc/brigade/claude-token | sudo tee /etc/brigade/jeton.env
sudo systemctl restart brigade-station
```

**If the GitHub connection fails** (`brigade : la station est installée, mais sa connexion GitHub
n'est pas faite`), the line above it says why: rerun the same command. It reinstalls nothing and
leaves the station running. **If the command had no terminal** (run from a script), it says so, and
stops before the connection: rerun it from a terminal on the server.

If the command stops on `brigade : installation refusée — …`, the line says why: the
machine is not a Debian, its architecture has no package, the download failed, or
`apt` refused (its output is just above). Nothing is left half-installed that `apt` cannot
resume: fix what it says, and rerun the same command.

## Cooking on Codex (a ChatGPT subscription, no Claude)

If Codex is your only engine, the station never needs `claude`, a Max subscription or a Max token. Step by step, on a Debian server
(a Mac follows, after step 4):

1. **Install the Codex CLI** where the station's account finds it, once (it is not in the package): `sudo npm install -g @openai/codex`
   (any way that puts `codex` in `/usr/local/bin` or `/usr/bin` does). Check it: `codex --version` (the station refuses a version older
   than its minimum, and says so).
2. **Run the install command with `BRIGADE_STATION_CODEX=1`**, from a terminal on the server:

   ```sh
   curl -fsSL https://github.com/benomite/brigade/releases/download/station/installer-station.sh | BRIGADE_STATION_CODEX=1 sh
   ```

   (Under `sudo`, keep the variable: `curl … | sudo BRIGADE_STATION_CODEX=1 sh`.) It does the same install and the GitHub connection
   (step 2 above), then **the Codex connection instead of the Max one**: `codex login --device-auth` under the `brigade` account. It shows
   a link and a one-time code: open the link in your browser, sign in with your ChatGPT account, type the code. The credential is kept in
   `/var/lib/brigade-codex/auth.json`, readable by the station's account only.
3. **Nothing else to edit.** The command also writes `/etc/brigade/codex.env` (where the kitchen reads that credential), sets the
   station's engine to Codex (`/var/lib/brigade/station-reglages.json`, `{"engine":"codex"}`, only if you had set none), and restarts
   the station. It ends on `la station est connectée à GitHub et à Codex`.
4. **Add your projects** as above. Each ticket is then cooked by Codex, judged by the pass and delivered as a pull request, exactly as
   on Claude: the same rail, the same pass, the same screens. The delivery sheet and the card say which engine cooked.

**On a Mac**, the same steps run under your account: install the Codex CLI (`npm install -g @openai/codex` or `brew install codex`), then
run the same command with `BRIGADE_STATION_CODEX=1` from a terminal (no `sudo`). It installs no `claude` and signs in with
`codex login --device-auth`; the kitchen reads that sign-in from `~/.codex/auth.json` (`BRIGADE_CODEX_CREDENTIAL_FILE`, set in its
launchd agent) and hands each agent a private copy, while `~/.codex` itself stays out of every agent's reach. Choose Codex as the engine
on this computer's card in the app.

Every engine keeps the three safeguards (isolation, network filter, trusted text only) on every station platform, inside that platform's
enclosure: the `bwrap` partition on Linux; on macOS, Claude Code's own sandbox for the Claude engines and a Seatbelt profile for the
engines run by the Codex CLI, whose only way out is its project's network door (the kitchen holds the doors itself when no door service
runs, as on a Mac). A station that cannot supply one (no enclosure to enter, as on Windows, or a Codex CLI too old) cooks nothing on that
engine and says which safeguard is missing.
**To sign in again** (expired login, new account), rerun step 2, or `sudo /usr/lib/brigade-station/node/bin/node
/usr/lib/brigade-station/runtime/src/engine/codex/connect-cli.ts`; with an OpenAI key rather than a subscription, add `--with-api-key`
and give the key on the standard input.

## 3. What the installation put in place

- **The `brigade-station` service**: a single one for the whole machine, whatever the number of
  projects. Adding or removing a project will touch no system file.
- **The `brigade` account**, under which the station and its cooks run. It is the one that does the
  Max connection.
- **`/var/lib/brigade`**, where the station will keep the configuration, the log and the clone of
  each of its projects.

And nothing else: no `sudo` rule. Everything comes from the package, and follows it: when the station
moves to a new version, its unit and its rights move with it.

### What the phone needs to reach the station

The phone's Second tab opens the second of a project on the station, over TLS, on the station's **port `7443`** (`BRIGADE_TERMINAL_PORT` changes it; on a station installed by the package, the port is held by `brigade-station-terminal.socket`, so change `ListenStream=` in a drop-in of that socket instead) at an **address the phone can route to**: the station publishes the machine's interface addresses, its host name and the names in `BRIGADE_TERMINAL_ADDRESSES` (a VPN name, a public name) in its gist's `terminal.json`, and the phone tries them. On a server behind a firewall or a NAT, open that port to the phone's network or put the phone and the station on one VPN, and declare the VPN name in `BRIGADE_TERMINAL_ADDRESSES`. The phone proves its account with the GitHub token it already holds, and trusts the station's self-signed certificate by the fingerprint in the gist; nothing else is shared. What opens and who can use it: [`what-leaves-the-machine.md`](what-leaves-the-machine.md).

## 4. Reviewing the station, later

Without root, from any account on the server:

```sh
systemctl status brigade-station
```

`active (running)` means it is running. The last lines of its log only appear there
if your account reads the system journal; otherwise, the app will show them to you.

A review's proof that fails on this server is replayed here, as the pass makes it, for
the base and for the delivery, with one command (root, so that it runs as the station's
service runs; [`runtime/README.md`](runtime/README.md), "Replaying a proof on the station"):

```sh
sudo /usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/commands/proof-replay.ts <project> <ticket>
```

## 5. Updating

The station does not update itself: to move to a newer version, rerun the step 1 command. It hands the
latest package to `apt`, whose `postinst` restarts the station. **The cooks in flight are not cut**
(#4401): each runs under a relay that outlives the station, and the station that comes back up follows
them to their end and finishes their tickets.
