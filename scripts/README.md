# scripts/ — outillage de release

## `update-partout.sh`

Fait descendre la version publiée du plugin dans tous les projets du poste. Geste du chef, sur son poste, une fois par release — voir le `README.md` racine (« Une release, une commande »).

**Ce qu'il fait.** Il met à jour le marketplace, lit la version du `plugin.json` du marketplace — donc celle de `main` —, puis fait `claude plugin update` pour chaque installation de `~/.claude/plugins/installed_plugins.json`, quel que soit son scope.

**Ce qu'il ne fait pas.**

- Il ne publie rien : la publication, c'est le merge sur `main` (voir plus bas). Il ne lit que le `plugin.json` du marketplace.
- Il saute les installations déjà à cette version (« déjà en X »). Le piège : un rôle modifié sans bump de `version` donne « déjà à jour » partout, alors que le rôle installé est plus vieux. Pas de bump, pas de mise à jour.
- Il ne réécrit ni les bindings, ni les settings des projets.
- Il ne change rien à chaud : la mise à jour ne s'applique qu'au redémarrage des sessions.

**Ce qui reste à la main après lui**, projet par projet — le script le réaffiche à sa sortie :

- **Redémarrer les sessions ouvertes** : toujours, rien ne change dans une session en cours.

## Publishing a change of the plugin

The marketplace publishes the `brigade` plugin **from `main`**, which is also the integration branch: there is one path. Since #4525 the plugin carries `/brigade:start` and `/brigade:ask` only (and `/brigade:ticket` since #4526, `/brigade:todo` since #4527) ([`docs/plugin.md`](../docs/plugin.md)). A changed command (`commands/start.md`, `commands/ask.md`, `commands/ticket.md`) reaches `main` through an ordinary PR, but reaches the installed projects only once `version` changes in `.claude-plugin/plugin.json`: without a bump, `scripts/update-partout.sh` answers "already up to date".

The gesture:

1. **Bump `version`** in `.claude-plugin/plugin.json`, in the same PR as the change, and run `claude plugin validate .`.
2. **PR to `main`**, from a branch of `origin/main`. Say in the PR which gates were run. Merging this PR **is** the publication.
3. **`scripts/update-partout.sh`**, by the chef, on their workstation, then restart the sessions.

## `delivery-holds/holds.ts`

One-off count of the deliveries that did not hold (#4939): reverted, or corrected within 48 hours. `node scripts/delivery-holds/holds.ts --since 2026-11-01 --until 2026-12-01` reads the git history of a clone (no GitHub call, no service) and prints the figure, each delivery with what reverted or corrected it, and where the count is uncertain. The header of the file says how a correction is linked to its delivery.

## `stranger-trial/stranger-trial.sh`

Creates a fresh virtual machine for the stranger trial ([`docs/stranger-trial.md`](../docs/stranger-trial.md)), opens it, and destroys it when you leave. The machine holds nothing of Brigade, Git, `gh` or `claude` beyond what the OS image ships.

- `scripts/stranger-trial/stranger-trial.sh macos` — a macOS virtual machine on an Apple-silicon Mac, with [Tart](https://tart.run) (`brew install cirruslabs/cli/tart`); the window of the machine opens.
- `scripts/stranger-trial/stranger-trial.sh linux` — an Ubuntu 24.04 Desktop virtual machine (systemd, with its browser) with [quickemu](https://github.com/quickemu-project/quickemu) (`quickget` and `quickemu` on the `PATH`), on a Linux (KVM), macOS (Hypervisor.framework) or Windows (inside WSL 2) computer, x86_64 or arm64: the script picks the image of the computer's architecture and says what is missing when the computer cannot run a virtual machine; its window opens on the installer of the stock Ubuntu image, which you finish without adding anything.

Each run names its machine after the OS, the time and the process, so two runs give two independent machines. Closing the window destroys the machine, and so does an interruption of the script: copy the report out before you leave.
