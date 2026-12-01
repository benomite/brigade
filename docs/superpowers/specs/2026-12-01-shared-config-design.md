# Shared configuration: projects follow the user across apps and stations

Date: 2026-12-01. Status: **approved by the chef on 1 December, with its six decisions.** Each step still follows its own plan and checks.

## Why

The chef: "I add a project from my phone, it is added to my Mac and to all the stations with no more effort."

A user's projects belong to the user, not to a project, an app or a station. Today:

- The app synced the user's preferences through a gist until #4803 (28 November) removed that. Projects, colors and order now stay on each computer.
- Each station cooks only the projects in its own file, `<station dir>/kitchen/projects`. Choosing a server in the app changes nothing on it. On a server, the owner prepares the clone and edits the file by hand.
- Nothing in the current stations reads or writes the old station gists. The phone still reads its project list from them, and cannot add a project.
- **Nothing stops two stations from cooking the same project** (#5047), and then work can be lost.

## Goals

1. A project added in any app, phone included, appears in all the others. The chosen station starts cooking it without any command.
2. It works for a new user with **no server**, including one who starts on a phone or on a computer that cannot cook.
3. The gist holds no name of a private repository, no secret, and needs no password or key carried from one device to another.
4. No project or work is lost during the migration, a failure, a removal, or when a computer is replaced.
5. Mac and Linux servers offer the same features, with one code for both. Only the installers differ.

## Not goals

- Several stations cooking one project: #5047, which can build on the lock below. Until then, **one station cooks a project**.
- Showing whether a station is online, its version or its health (#5047). The old, outdated display goes.
- A team sharing one configuration. It belongs to one GitHub account.
- Local folders, quotas, Claude's calibration, tokens and passwords. They stay where they are.

## What would make it a failure

- Two stations that know the lock launch agents, or publish work, for the same project.
- An unreadable, empty or out-of-date gist stops a project, or moves it without its work being published.
- A new user must understand "stations" before seeing a first ticket cooked.
- Text from the gist reaches an agent, or the gist changes a sandbox or network rule.

## Approaches

**Where the user's list lives**

| Approach | For | Against |
|---|---|---|
| **A. A secret gist, with repository IDs** (the chef's choice) | no setup, available on every device, no names of private repositories | readable by anyone with its link; changing it commands the stations |
| B. A private repository | truly private | the chef: "a bit of a pain, and not very friendly" |
| C. An encrypted gist | hides everything | a key to give to every device and station; losing it loses the list |
| D. Nothing shared | no new channel | every project added again on each device, and by hand on each server |

**What guarantees one station per project**

| Approach | For | Against |
|---|---|---|
| The gist alone, with release messages between stations (first draft) | one place | GitHub cannot refuse a gist change based on an old version. The builder check found several ways for two stations to cook: out-of-date writes, two gists, stations that have not joined. Each needs its own rule. |
| **A lock in the project's repository** (recommended) | git refuses a change if the lock has moved since it was read; it does not depend on the gist; every station can use it, joined or not; #5047 can build on it | one more reference in each repository; stations must be updated before the rule is complete |

**So the gist says what the user wants, and the lock decides who works.** A mistake in the gist can ask for the wrong station. It can never make two stations cook.

## The lock

A git reference outside branches and tags, `refs/brigade/station`, in each project's repository. It points to a small commit made only from a random station ID, with a fixed date and author, so **every machine computes the same commit for the same station**. Reading the lock is one `git ls-remote` with no fetch. The commit holds no name. On a public repository, anyone can see the random ID. A normal clone does not fetch this reference.

1. **Every change says what it expects to find** (`git push --force-with-lease`, with the lease on the exact commit). Git refuses the change if someone changed the lock since.
2. **A station only takes a lock that has never existed.** After that, **the lock is never deleted**. It moves straight from one station to another, or to the fixed mark `stopped`. Only its holder, or the user, moves it.
3. **From the second release, a station acts on a project only while it holds its lock.** It checks at the start of a turn, then again just before each launch, push, publication, label change and merge for that project. If it cannot read the lock, it does not act.
4. **Every station takes part, joined or not, for every line of its file,** including those written by hand. For a project cooked today with no lock, the first updated station takes it. Any other one says in its log and in `brigade status` which station holds it, and, from the second release, stops working on that project.
5. Agents cannot move the lock, because they have no GitHub token. A lock reference in a local clone is never trusted; only the one on GitHub is.

**The limit:** a check and the action after it are not one step. A push or merge already being sent when the user moves the lock can still arrive. The holder only gives up the lock after it has finished (below), so this only concerns a computer that the user declares lost. Stations older than the lock ignore it, so **step 1 must be installed on every station before the next steps**, and the app says which stations must be updated when it knows. The rule "every station" only becomes true then.

**Checked on 1 December, in throwaway local repositories (git 2.50.1):** two stations taking the lock at the same time, 20 times out of 20, gave exactly one winner, and it held the lock. A station with an old view could neither release nor take back a lock held by another. A normal clone did not fetch the reference.

**Checked on GitHub on 1 December,** with the chef's agreement, using a temporary reference (`refs/brigade/lock-test`) in Brigade's public repository:

- A free lock was taken. A second station, and then a station with an old view, were refused and changed nothing. A lock was passed straight from one station to another.
- Two stations taking the lock at the same time: exactly one winner, which held the lock, 10 times out of 10.
- The API that the phone can use (GraphQL `updateRefs` with `beforeOid`) moved the lock when its view was right. With an old view, it changed nothing, but the error was vague ("Something went wrong"). **Any error is therefore treated as a refusal, and the lock is read again before the app says anything.**
- The reference was removed at the end, and its absence was checked. No workflow run for this reference was found.

**Still to check:** a private repository, organization repositories with rules on references, git 2.39 (the Linux server's version), the API from the Android app itself, and creating a station's commit through the API in a repository that does not have it yet (the test had pushed both commits first). Step 1 checks the first three on its first projects. From the second release, if a rule refuses the reference, the project is not cooked and the station says why: **it never cooks without the lock**. In the first release, the station still cooks the project and reports the problem. The last two are checked before the phone can move a lock. If one fails, declaring a computer lost starts on the desktop only.

## What the gist holds

One secret gist on the user's account, with one small file for each item. GitHub's gist update changes only the files it names. If two devices change the same file, the last write wins and each app shows what GitHub kept. With the lock, this can cost the user a new choice, but never lost work or two stations cooking.

| File | Content | Written by |
|---|---|---|
| `brigade.json` | format version, and the marker that identifies this gist | the app or command that creates it |
| `project-<id>.json` | the wanted `station` (a station ID, or none), `removed` | the apps, and `brigade project` |
| `look-<id>.json` | colors and rank only, so that changing them never touches the station | the apps |
| `station-<id>.json` | a random station ID, its name (chosen by the user), and `mac` or `linux` | the app on a Mac, `brigade join` on a server |
| `state-<id>.json` | only for projects wanted from this station or that it still holds: `refused` with a fixed code, or `finishing` with a fixed code | that station only, and only when it changes |

- `<id>` of a project is **GitHub's numeric repository ID**. (Node IDs have two valid forms for the same repository, so two clients could create two files.) Apps and stations turn the number into a name through their own access. GitHub answers 404 to anyone without access to a private repository (checked on 1 December). **No name of a repository or client is stored.** A custom project name stays on its device. The station name's field says that it can be read by anyone with the link.
- **Removing writes `removed`; it never deletes a file.** A missing file is an error, not a removal.
- **Changes of station or removals are never queued offline.** They need GitHub at that moment, after reading the latest version. Colors and order can wait for the network.
- The old gists are not reused: they hold names in clear, and a gist keeps its past versions.
- **Finding it:** a device lists the account's gists and looks for `brigade.json` without `replaced`. If there are several (two devices created one at the same time), all devices use the oldest, then the lowest ID. An app copies there what only the others have, marks them `replaced`, and says so. Nothing is deleted.
- **Replacing a gist whose link leaked:** the app copies the files to a new secret gist, then marks the old one `replaced`, **without the new link**. A device or station that sees this mark finds the new one by listing the account's gists. Old versions can be read until the user deletes the old gist.

**The state file changes what the chef was told** (stations only read the gist). Without it, the app could show who holds a project, but not why an addition was refused, or what still has to be finished before a move. It has no free text, and nothing is written unless it changes. It is not a sign of life. The chef approved it.

## Which station cooks a new project

There is **no "default station" setting**, and nothing assumes a server.

| Stations in the configuration | What adding a project does |
|---|---|
| none, on a computer that can cook (a Mac today) | it offers **Cook it on this computer**, already chosen. This adds the Mac as the first station. Before confirming, it says that the computer must be on and awake, and that cooking uses the Claude subscription. |
| none, on a phone or a computer that cannot cook | the project is added and says **No station cooks it yet**, with the next steps: open Brigade on a Mac, or set up a server |
| one | it is already chosen and shown. No question to answer. |
| several | the last one chosen for a new project **on this device** is already chosen; the user can change it. The first time on a device, the user chooses. |

- Before adding, the app reads the project's lock. If a station holds it, even one that has not joined, the app says so and **does not offer another one**. If the lock is `stopped`, adding the project moves the lock to the chosen station as part of the user's action.
- A station added later **never takes a project by itself**. When some projects have no station **and no lock held by a station**, the app offers once to cook them there ("3 projects are waiting for a station"), and the user confirms.
- Adding a server later does not move what a Mac cooks.
- The app never offers as a station a computer that cannot launch agents, such as Windows today. Today's desktop kitchens on Windows and Linux follow the lock (rule 4) but cannot join.

## What a station does

1. `brigade join` (server) or the app (Mac) adds the station and keeps its ID on that machine. A station that has not joined creates its own random ID for the lock, keeps it when it joins, and keeps cooking its file.
2. Once joined, it reads the gist every minute with a conditional request (an authenticated 304 does not use the primary quota).
3. It accepts the gist only if it is secret, owned by the GitHub account the station uses, in a known format, and within size limits. Every field is checked. Unknown fields are ignored.
4. For each project wanted from it, GitHub must say that the repository exists, is not archived, and that **this account can write to it**. The station gets the name and default branch from GitHub, never from the gist. The folder name is built from GitHub's name under strict rules, with the owner added if two projects would share a name.
5. If there is no clone, it clones the repository into its own folder with its existing GitHub access. It then adds the project to its file, and takes the lock if there has never been one. A failed clone leaves nothing half made, and is tried again.
6. **The kitchen keeps reading only `<station dir>/kitchen/projects`, and checks the lock.** The file is also the last correct list. Settings kept on that station (`CLONE=`, `PLACES=`) are never overwritten. The Mac's existing **Cook it on this computer** action changes the gist instead of adding a line directly, once the Mac has joined.

**When something goes wrong**

- **The gist cannot be read, or an item is invalid, missing or empty:** nothing changes. A station keeps cooking what it holds, including after a restart. No other station can, because of the lock.
- **The lock cannot be read:** the station does nothing for that project until it can. Cooking needs GitHub anyway.
- **Project refused:** the code is one of `no-access`, `read-only`, `archived`, `missing`, `clone-failed`, `invalid` or `held-elsewhere`. The app turns it into a sentence with the next step.
- **Line not in the gist:** it is cooked while its lock allows it, and `brigade status` lists it. A line whose project the gist gives to another station, or marks `removed`, is treated as below.

## Remove, move, replace a computer

When the holder reads that a project is `removed` or wanted elsewhere, it **finishes** before it gives up the lock:

1. It launches no new agent for this project: no cook, review, manager or supervisor. Running agents end, and their results are handled as today: work is committed, pushed and published.
2. It checks that nothing for this project exists only on this machine: a delivery not yet published (even a parked one), a repair in progress, a local commit or an uncommitted file in a worktree, or a ticket still `taken` by one of its agents.
3. If something remains, it stays `finishing`, with a code for what is left, and keeps the lock. **It never gives up the lock while work exists only there.** The app shows what is left. `brigade project release --leave-work`, run on that machine, lets the user leave that work there after a warning. Nothing is deleted.
4. Otherwise, **in one change**, it moves the lock to the wanted station, or to `stopped` if the project is removed or has no wanted station. If the wanted station changed meanwhile, the new holder finishes in the same way and passes it on. If the project comes back to this station before that, it starts launching again. Clones, branches and tickets stay.

**Lost or replaced computer:** "This computer no longer cooks" lists the projects whose lock it holds. After a warning, the app moves each lock **straight to the chosen station, or to `stopped`**, checking that it was still the lost computer's. The warning says: "Work that is not yet on GitHub stays on that computer. Only continue if it is off, lost or no longer used." If that computer comes back, even without access to the gist, **it sees that it no longer holds the lock and does not launch, publish or merge anything**. Its agents still running end, and their work stays there. Only the limit described under "The lock" remains.

## What the user sees

- **Same list everywhere.** Colors and order follow the user. An app that cannot reach GitHub shows its last list and says that it is not up to date.
- **Who cooks:** the app reads the lock and shows the station's name. If it has not joined, the app says "a station that has not joined". This does not say whether that station is online.
- **Phone:** it can add a project, choose its station, and see whether it is waiting, cooking, finishing or refused. It creates no local folder.
- **Desktop:** a project added elsewhere appears at the next reading. Its local folder is prepared only when it is needed (the second, a shell).
- **Commands**, the same on Mac and Linux: `brigade join`, `brigade project add|remove|list|release`, `brigade status`, `brigade logs`. `project add` and `project remove` change the same gist as the apps.

## Security

- **The gist is a new way to command stations.** Anyone who can change it can choose what the stations cook. Only tokens of the user's account with gist rights can write to it. Today, those tokens can already write to the user's repositories. A token limited to gists could now also choose between the repositories the account can write to. It could ask a station to stop or pass on a project, but could not move a lock.
- **The lock needs write access to the repository.** On a shared repository, other people with write access can move it, as they can already push code. They could stop a project's cooking. They could not make a station start, because a station also needs its own project line.
- **Write access is required** (rule 4 of "What a station does"), so a public repository made by someone else is refused, as the account cannot write to it. Accepting an invitation to a repository gives this write access.
- **No text from the gist reaches an agent,** in a prompt, a file, an environment variable or a command argument. Agents read only the project's own clone and the trusted GitHub text they read today. Colors, station names and ranks never reach the runtime.
- The gist cannot change a sandbox, a network list, a risk zone, a release rule, a model, a quota, a path, a command or a number of places. The lock holds only a commit ID, compared with known ones; its message is never read.
- **The lethal trifecta:** agents get no token and no new outside source, and no new way to send data out. The station reads the gist, never an agent, and writes only fixed codes to it. Agents can already reach GitHub. They do not know the gist's link, and nothing gives it to them: not a prompt, a log they read, or a file in their sandbox.
- **Stations already have gist rights today.** GitHub cannot limit a token to one gist, so a station's token could change the whole configuration. The station code writes only its own state file. A compromised station could therefore change which projects the other stations are asked to cook.
- Link leaked: someone could read the number of projects, their IDs (the names of the public ones), colors and order, station names and state codes. They could not change anything. Replacing the gist is described above.
- A security review compares this section with the code before each merge that changes the lock, or what a station reads, accepts or writes. These files are risk zones, so the chef approves the merge.

## Migration

1. **Step 1, the lock, is installed on every station first.** Each takes the lock of the projects it already cooks. If two stations already cook one, only one takes it, and the other says so. Its unpublished work stays there.
2. The app prepares the list from three sources: this computer's projects, its own station's file, and the old gists that the phone reads. **The user sees the list and confirms it.** A repository that cannot be read is shown, and is not dropped. The gist is created **without giving projects to a station**, so nothing moves.
3. Each station joins and shows the projects whose lock it holds. The user confirms that they stay there, and the gist records it. Projects cooked by a station that has not joined are never offered elsewhere, because their lock says so.
4. The phone reads the new gist, and falls back to the old ones if there is none. **The chef checks on their phone that every project is there.**
5. Only then does a separate ticket remove the old station gist code (pairing, presence, requests). **The old gists stay on the account; deleting them is the user's choice.**

A user with nothing to migrate gets a new gist when adding a first project.

## Steps

Each step is useful alone, starts from `main`, and has its own review and release. A step's epic is filed only once the one before is installed and checked.

0. **Test the lock on GitHub**, with a temporary reference in Brigade's repository. Done on 1 December; the results are under "The lock".
1. **The lock:** one station per project, for every station and line. No gist. The [plan](../plans/2026-12-01-one-station-lock.md) ships it in two releases. The first takes and reports the lock and blocks nothing. The second enforces it once every station has been checked. To hand over a project, `brigade project release` finishes as above, then moves the lock to a given station ID or to `stopped`. `brigade project take` and the app let the user take back a project, for example on a replaced computer, after a warning. A station folder copied to another computer gets a new ID when both computers can be identified. *Useful alone: today, nothing stops two stations from cooking one project.* *Check on two test stations.*
2. **Shared list in the apps:** create, read and replace the gist, migration step 2, colors and order, and the phone reads it. *Check: every project is on the phone.*
3. **Stations follow it:** `join`, checks, cloning, the state file, the other commands on Mac and Linux, removing and moving a project as above, "This computer no longer cooks", migration step 3, and the security review. *Check: a project added on the Mac starts on the server, and one computer replaces another on two test stations.*
4. **Add from any app, phone included,** with the choice of station above. *Check: a new user on one Mac without a server, and the chef's phone with the box.*
5. **Remove the old gist code,** after migration step 4.

**Size:** on 1 December, after #4902, `app/src` had 29,388 lines (limit 30,000, so 612 left) and `runtime/src/kitchen/` had 984 (limit 1,000). **The app steps need room first.** Until the phone reads the new list, the old gist code it still needs stays, so step 2 starts by removing app code that nothing uses, in its own ticket. The new code goes outside `runtime/src/kitchen/`. There, the kitchen only gets the lock check and a way to launch nothing new for a project. Count again before filing each epic. If a step does not fit, code is removed first: no limit is raised.

## Relation to #4245 and #5047

- The **lock** is a first building block for #5047, which still has to define how several stations share a project's tickets.
- This replaces #4245's pairing and presence through gists (#4743), and its `project add|remove` part of #4739. From the comparison of 1 December:
  - Kept with no change, as separate tickets: removing the native Windows installer (#4746), and read-only `brigade status` and `logs`. Both can ship before this work, which then adds to these commands.
  - A standalone Mac station (its own account, installed outside the app) gets its own design after step 3, tested on a Mac VM. **Claude's network filter stays** (the chef's decision); macOS's firewall may only be added to it. The current kitchen stays until the new one is proven.
  - Removing the kitchen that the Windows and Linux **desktop apps** start needs a check of existing installations first. The Linux server is not concerned.
  - The Linux `.deb` stays. The same tests check the same features on both systems (the chef: one format if possible, otherwise the same features).
  - The rest of #4245 is not rebuilt. `epic/4245` is never merged. Once this document is on `main`, #4245 and #5062 are closed with a comment that points here, as the chef agreed.

## Left to the builder

Module names, file layout within the limits, the order of checks in a turn (within rule 3 of "The lock"), screen layout (with the approved design rules, and the chef's review of the screens once it is on), retry delays, and the exact size limits and wording of messages. All text in the app is in English. Nothing here may be built in a way that weakens a security, failure, migration or "one station" rule.

## The chef's decisions (all approved on 1 December)

1. **A lock in each project's repository**, with a random station ID and no name, shipped first and for every station. With it, a second station that cooks the same project stops.
2. **A test on GitHub first:** a temporary reference (`refs/brigade/lock-test`) in Brigade's repository, deleted at the end. Done.
3. Stations write **their own state file** (`state-<id>.json`): fixed codes, only when something changes.
4. **No default station**: the rules under "Which station cooks a new project".
5. **"This computer no longer cooks"** can be used without an answer from that computer. Work that is only there stays there.
6. Closing #4245 and #5062 once this document is on `main`. Done.
7. With the plan of step 1: **two releases** (report the lock, then enforce it), **taking a project back in the app** from the second one, and **detecting a station folder copied** to another computer.
