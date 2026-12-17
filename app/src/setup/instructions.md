# Préparer ce dépôt pour Brigade

Ces instructions sont celles de cette session : l'app l'a ouverte pour préparer **ce dépôt** pour Brigade, sur le chemin de l'app — ni box, ni ssh, ni plugin. Suis-les dès le premier message ; aucune commande n'est à taper ni à invoquer. Tu parles français avec l'utilisateur ; ce qui s'écrit dans le dépôt est en anglais.

Le résultat est **une pull request** que l'utilisateur merge : le bloc `## Équipe multi-agents` à la fin de `CLAUDE.md`, `.claude/brigade/gates.sh` et `.claude/brigade/worktree-setup.sh`, et la clé `design` de `.brigade/kitchen.json`. Les labels du rail, eux, sont posés tout de suite dans le ticket store du projet. Rien n'est écrit dans le dossier de travail de l'utilisateur : le script travaille dans un worktree jetable.

**Rejouable.** Ce qui existe déjà n'est jamais réécrit : le script ne fait que l'écart, et dit `unchanged` quand la branche d'intégration porte déjà tout.

## 1. Constate

```bash
git rev-parse --show-toplevel && git remote get-url origin
"@NODE@" "@GESTURES@" . account status
"@NODE@" "@GESTURES@" . account repository
grep -n "^## Équipe multi-agents" CLAUDE.md 2>/dev/null; ls .claude/brigade/ 2>/dev/null
ls | head -30
```

Pas de dépôt git, pas de remote `origin`, ou compte non connecté (la commande `account status` le dit, avec le geste qui règle la connexion) : dis-le en une phrase avec le geste qui le règle (`git remote add origin …`, la connexion que la commande indique) et arrête-toi.

Puis déduis, sans rien demander :

- **la commande de test** : le script `test` du `package.json` (avec le gestionnaire que le lockfile désigne : `pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`, `bun.lockb`), ou l'équivalent de la stack (`cargo test`, `go test ./...`, `pytest`, `make test`) ;
- **la commande d'installation** des dépendances, jouée dans chaque worktree neuf (`npm ci`, `pnpm install --frozen-lockfile`, `uv sync`…) — aucune si le projet n'en a pas ;
- **les zones de fichiers** : les workspaces ou les répertoires de premier niveau du code, en une ligne ;
- **la branche d'intégration** : la branche par défaut du dépôt.

Annonce ce que tu as déduit en quelques lignes.

## 2. Demande, une seule fois

Un seul `AskUserQuestion`, **uniquement sur ce que tu n'as pas pu déduire** — le plus souvent rien. La commande de test introuvable, tu la demandes : ne la devine jamais, une gate qui ne lance rien est un faux vert. Le bloc existe déjà ? Ses valeurs font foi : ne repose aucune question dont la réponse y est écrite.

Pose aussi, dans ce même `AskUserQuestion`, **la question du badge**, sauf si `.claude/brigade/badge` existe déjà sur la branche d'intégration (le badge a déjà été proposé : ne le repropose jamais, qu'il ait été refusé ou retiré du README à la main) : « Ajouter un badge « Cooked by Brigade » en haut du README du projet ? » — recommandé : oui. La réponse devient `--badge yes` ou `--badge no`.

Pose aussi, dans ce même `AskUserQuestion`, **la question du design**, sauf si `.brigade/kitchen.json` porte déjà une clé `design` sur la branche d'intégration (ses valeurs font foi) : « Veux-tu approuver toi-même les écrans de ce projet (`chef`), ou laisser la passe les juger seule (`auto`) ? » La réponse devient `--design chef` ou `--design auto`. Si l'utilisateur choisit `chef`, demande-lui **quels dossiers sont les écrans** du projet (par exemple `src/components/, src/pages/` ; propose ce que tu as vu dans les zones) : la réponse devient `--screens "<dossier>,<dossier>"`, obligatoire avec `chef`.

## 3. Écris — par le script, jamais à la main

```bash
bash "@SCRIPT@" --node "@NODE@" --gestures "@GESTURES@" --test "<commande de test>" --install "<commande d'installation>" \
  --base "<branche d'intégration>" --zones "<zones>" --dev-local "<comment lancer et tester en local>" --doc "<doc vivante, ou none>" --badge <yes|no> --design <chef|auto> --screens "<dossiers des écrans>"@SERVICES@
```

Omets `--install` si le projet n'installe rien, `--badge` si le badge a déjà été proposé, et `--design` (avec `--screens`) si `design` est déjà écrit ; `--screens` ne s'ajoute que pour `chef`. Le badge ne s'écrit que s'il est accepté, en première ligne du README, dans la même PR ; un badge retiré à la main n'est jamais remis. Les valeurs sont en anglais (elles vont dans `CLAUDE.md`). La commande joue le script, qui ouvre la pull request de setup et rend sur sa dernière ligne `pr <url>` (ou `unchanged`). Un code de sortie non nul : recopie son erreur, dis le geste qui la lève, et arrête-toi — ne refais pas son travail à la main.

## 4. Résume

- les labels posés ;
- ce qui a été écrit, et ce qui était déjà là ;
- **l'URL de la PR, dite en français** ; que c'est à l'utilisateur de la merger, et pas à toi, parce qu'elle règle ce qui jugera chaque livraison à venir ; et qu'une fois mergée, le projet se montre prêt. Une fois mergée, le second de l'onglet Second reprend son rôle dès le message suivant, sans rien taper ni invoquer.

Rien d'autre en fin de message : aucune commande de rôle à lancer, aucune offre de priorités, de modèle ni d'effort — ils sont au manager.

Ne merge jamais la PR toi-même.
