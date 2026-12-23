# scripts/app-release — does this merge publish a new app version?

`decider.ts` takes the files a merge changed and the existing app tags, and says whether the app changed and which `app-v<version>` tag the merge publishes.

```
git diff --name-only <before> <after> | node scripts/app-release/decider.ts --tag app-v1.2.3 --tag app-v1.2.2
```

Output (lines a workflow can append to `$GITHUB_OUTPUT`):

```
changed=true
tag=app-v1.2.4
```

or just `changed=false`.

**The rule.** The app changed when at least one changed file is under `app/` and not under `app/test/`, or under `runtime/src/`: the app bundles the runtime code it imports, so a runtime fix of what the app shows must ship in a new app (#3828). The rest of `runtime/`, `docs/`, `scripts/` and `app/test/` alone do not count.

**The version.** The patch number of the highest `app-v<major>.<minor>.<patch>` tag, plus one. The format and the comparison are the app's own update check (`app/src/update/flux.ts`, imported by the script and its tests). With no such tag, the starting version is `1.0.0` (`VERSION_DE_DEPART`). Minor and major bumps are made by pushing the tag by hand.

**Tests.** `npm --prefix scripts/app-release test` (Node 26, nothing to install).

## Packages and release notes — `paquets.ts`

`paquets.ts` knows the packages of a release and the platform of each: the app (`Brigade-<v>-mac-arm64.dmg`, `Brigade-<v>-windows-x64-setup.exe`, `brigade-<v>-linux-x64.AppImage`, and on the unsigned path `Brigade-<v>-android.apk`) and the station (`installer-station.sh`, `brigade-station-linux-amd64.deb`, `brigade-station-mac.tar.gz`, `installer-station.ps1`, `brigade-station-windows.zip`; the station runs on Linux and macOS, both installed by `installer-station.sh`, and on Windows, installed by `installer-station.ps1`). The station's `installer-station.sh`, `installer-station.ps1`, `brigade-station_amd64.deb`, `brigade-station-mac.tar.gz` and `brigade-station-windows.zip` keep their names, which the install command, the script and the running stations read, so the `.deb` is published twice.

```
node scripts/app-release/paquets.ts notes --produit app --version 1.0.3 [--signe] [--commit <sha>]   # dry run: prints the release notes
node scripts/app-release/paquets.ts renommer --version 1.0.3 --dossier <dir>                         # build names -> release names
node scripts/app-release/paquets.ts fichiers --version 1.0.3 [--plateforme Linux] [--signe]          # the app's release names, one per line
```

The AppImage is built under its release name by `app/packaging/linux.ts`, and attached to the release by the `app-release-linux` workflow after `publier-app` has published it: that workflow reads its name from `paquets.ts fichiers --plateforme Linux`. It is unsigned on both paths.

The notes are a table: package, platform, what it is, and the steps to open it when unsigned (Gatekeeper on Mac, SmartScreen on Windows, the executable bit on Linux — the AppImage's and the station script's —, unknown apps on Android). `publier-app` and `publier-station` run it and hand the output to `gh release create --notes-file`.

## Retention

The releases page keeps the 5 latest app releases and the 5 latest station releases, tags included. `garder-les-dernieres.sh <app-v|station-> <n> [--simuler]` deletes the older ones (`gh release delete --cleanup-tag`); `publier-app` and `publier-station` run it after each publication, and the `retention-releases` workflow (run by hand) purges the backlog. A box more than 5 versions behind cannot reach the next one: it must be reinstalled from the page.

## Why the app is not published — `diagnosis.ts`

The `publier-app-retard` workflow runs it every hour on what GitHub says: the latest `app-v*` release and the `publier-app` runs of main since it, with their jobs. When runs tried to publish for three hours (`HOURS_BEFORE_TICKET`) and none did, it prints the ticket the kitchen gets: the job that fails and why (no runner assigned, still waiting for one, or the failing step of a build), the runs already tried with their reruns, and the fix to make in the repository. It never asks a person to act: on a public repository it says Actions minutes are not the cause. Nothing is printed when no ticket is due.

```
jq -n '{now, private, release, runs}' | node scripts/app-release/diagnosis.ts
```
