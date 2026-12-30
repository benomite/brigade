# L'app installable du Mac

Un `.dmg` pour Apple Silicon : glissée dans Applications, l'app s'ouvre sans clone du dépôt, sans
`node` ni `npm` sur la machine. Elle porte le runtime de sa station et le `node` qui le joue. Le
parcours du chef est dans [`docs/app.md`](../../docs/app.md), « Lancer l'app » ; ici, ce que le
`.dmg` porte et comment il se construit.

L'APK Android se construit d'ici aussi, par sa propre commande : [« L'APK Android »](#lapk-android),
plus bas.

L'installeur Windows aussi, par `node app/packaging/windows.ts` : [`WINDOWS.md`](WINDOWS.md).

L'AppImage Linux aussi, par `node app/packaging/linux.ts` : [`LINUX.md`](LINUX.md).

## Construire

Sur un Mac (Apple Silicon ou Intel), depuis un clone, avec Node 26 et les dépendances de l'app posées
(`npm --prefix app start` les pose, ou `npm ci --ignore-scripts --prefix app`) :

```sh
npm --prefix app run dist
```

écrit **`app/packaging/construit/Brigade-<version>-arm64.dmg`** (ignoré par git) et dit son chemin :

```
brigade: app built — app/packaging/construit/Brigade-0.20261019.151600+g76f93fe-arm64.dmg (version 0.20261019.151600+g76f93fe, arm64, signed ad hoc)
```

| Option (`npm --prefix app run dist -- <option>`) | Sans elle |
|---|---|
| `--version <v>` | `0.<AAAAMMJJ>.<HHMMSS>+g<commit>` : la date (UTC) et l'empreinte du commit construit, comme le paquet de la station |
| `--sortie <dossier>` | `app/packaging/construit/` |
| `--release` | un APK de debug ; avec elle, `./gradlew assembleRelease`, signé de la clé de release (« La clé de release » plus bas), et un refus (code 2) si elle manque |
| `--electron <zip ou Electron.app>` | l'Electron darwin-arm64 de la version que déclare l'app, téléchargé sur GitHub et vérifié contre les empreintes de son paquet npm (le cache d'Electron le garde) |
| `--node <binaire>` | le `node` officiel darwin-arm64 de nodejs.org, dans la version du `node` qui lance la commande, vérifié contre son `SHASUMS256.txt` |

Un `--node` donné doit être un binaire macOS arm64 qui ne lie rien hors du système : celui
d'Homebrew est refusé (il lie `libuv`, `icu4c`… qu'un Mac sans Homebrew n'a pas). Il faut `ditto`,
`otool`, `codesign` et `hdiutil`, tous du système. Ailleurs que sur un Mac, la commande refuse
(code 2) sans rien écrire.

Codes de sortie : 0 construit, 1 la construction a échoué, 2 refus — rien n'est écrit.

## Publier

Le workflow [`publier-app`](../../.github/workflows/publier-app.yml) publie l'app tout seul, comme
[`publier-station`](../../.github/workflows/publier-station.yml) publie la station : **à chaque merge
sur `main` qui change l'app**, une release `app-v<version>`. Personne ne pose de tag.

1. Le job `decider` prend les fichiers changés depuis le dernier tag `app-v*` (sans tag encore, ceux
   du push) et les passe à [`scripts/app-release/decider.ts`](../../scripts/app-release/README.md),
   avec tous les tags `app-v*`. L'app a changé quand un fichier d'`app/` hors d'`app/test/` a changé ;
   la version est le correctif du plus haut tag plus un (`1.0.0` pour le premier) — ou, quand la PR mergée
   part d'une branche `epic/*`, la mineure plus un et le correctif à 0 (`app-v1.1.4` donne `app-v1.2.0`, avec
   `--minor`). Sinon, le run
   finit vert, sans rien construire ni publier, et son résumé dit « nothing to publish ».
2. Le job `detecter-secrets` regarde la seule présence des six secrets de signature
   ([`docs/app-signing-secrets.md`](../../docs/app-signing-secrets.md)) et choisit le chemin. Aucun
   n'est posé : chemin **non signé**. Sinon : chemin **signé**, et `verifier-secrets` refuse qu'il en
   manque un (rien n'est construit, la PR mergée reçoit un commentaire qui le nomme, le run finit
   rouge).
3. Les jobs `mac` (runner `macos-15-intel`, qui construit le .dmg arm64 : les runners `macos-15` arm64 ne venaient plus, #6243 ; `macos-14` est retiré depuis le 2 novembre 2026, #2013), `windows` (runner Windows) et, sur le chemin non signé seulement,
   `android` (runner Linux) construisent, chacun avec la commande de son poste et cette version :
   `npm --prefix app run dist -- --version <v>`, `node app/packaging/windows.ts --version <v>` et
   `node app/packaging/android.ts --release --version <v>` (l'APK signé de la clé de release, « La clé de
   release » plus bas). Ce sont les mêmes jobs des deux chemins : seules
   leurs étapes « Signature (Mac) » et « Signature (Windows) » ne jouent que sur le chemin signé.
4. Le job `publier`, une fois les constructions faites, crée le tag et la release `app-v<v>` sur le
   commit du merge, aux noms que lit l'app installée (`app/src/update/flux.ts`), tous à la
   racine. Les constructions écrivent `Brigade-<v>-arm64.dmg`, `Brigade-<v>-x64-setup.exe` et
   `Brigade-<v>.apk` ; `scripts/app-release/paquets.ts renommer` leur donne les noms de la release,
   qui disent la plateforme (`-mac-arm64`, `-windows-x64-setup`, `-android`), et réécrit ces noms dans
   `latest-mac.yml` et `latest.yml` (les octets, donc le sha512, ne changent pas). Les notes de la
   release commencent par ce qui change (`scripts/app-release/changements.ts` : la section `## What changes for the
   user` de la PR d'epic, le titre de la PR d'un ticket seul), puis viennent de `paquets.ts notes` : un tableau, une ligne par paquet, avec sa plateforme et
   comment l'ouvrir quand il n'est pas signé (Gatekeeper, SmartScreen, bit d'exécution de l'AppImage,
   clés inconnues d'Android).
   Pour voir ces notes sans rien publier : `node scripts/app-release/paquets.ts notes --produit app
   --version 1.0.3` (ou `--produit station`). Rien n'est publié si une construction échoue. La release est marquée « latest » :
   `releases/latest` mène à l'app. La station a sa propre adresse, `releases/download/station/`.
5. Le job `alerter` joue quand une construction ou `publier` échoue ou est annulée : il ouvre une issue
   `publier-app: <tag> was not published…` (ou commente celle qui est déjà ouverte), avec le lien du run
   et les jobs en cause. Si les annotations du job parlent d'une image de runner retirée ou en
   « brownout », le titre le dit : il faut alors changer le `runs-on` du job.
   Après chaque publication, le job `fermer-alertes` (#3089) ferme chaque alerte ouverte dont la
   release, lue dans son titre, est maintenant publiée — par ce run ou par un run rejoué —, avec un
   commentaire d'une ligne qui nomme le run qui l'a publiée. Une alerte dont la release ne l'est pas,
   ou qui en signale une autre encore non publiée, reste ouverte.
6. Le workflow `publier-app-retard` (#6279) joue toutes les heures : quand aucune app n'est publiée depuis
   trois heures alors que main a bougé (des runs de `publier-app` ont voulu publier depuis la dernière
   release `app-v*`), il ouvre un ticket `publier-app: main was not published for <n> hours, <job> got no
   runner` (ou `failed to build`), que la cuisine prend : le job en cause et pourquoi (aucun runner, ou
   l'étape en erreur), les runs déjà tentés avec leurs relances, et le correctif à faire dans le dépôt,
   sans geste humain (`scripts/app-release/diagnosis.ts`). Un seul ticket ouvert, récrit quand le
   diagnostic change, fermé quand une release plus récente que lui est publiée.

| | Chemin signé | Chemin non signé |
| --- | --- | --- |
| Quand | les six secrets sont posés | aucun n'est posé |
| Mac | `Brigade-<v>-mac-arm64.dmg`, signé Developer ID, notarisé, agrafé, et `latest-mac.yml` | `Brigade-<v>-mac-arm64.dmg`, signé ad hoc, et `latest-mac.yml` (#2431) |
| Windows | `Brigade-<v>-windows-x64-setup.exe`, signé, et `latest.yml` | `Brigade-<v>-windows-x64-setup.exe`, non signé, et `latest.yml` |
| Android | rien | `Brigade-<v>-android.apk`, signé de la clé de release, la même à chaque release |
| Linux | `brigade-<v>-linux-x64.AppImage`, non signée, attachée ensuite par `app-release-linux` | la même |
| Mise à jour des apps installées | oui, par `latest-mac.yml` et `latest.yml` | sur un Mac, oui, par `latest-mac.yml` ; sous Windows aussi, par `latest.yml` (#4058) |

Quatre fichiers sur chaque chemin, publiés par `publier-app`. Le workflow
[`app-release-linux`](../../.github/workflows/app-release-linux.yml) joue après chaque run réussi de
`publier-app` et attache à la même release un cinquième, l'AppImage Linux ([`LINUX.md`](LINUX.md),
« Publish »). Sur le chemin non signé, avant de publier `latest-mac.yml`, le job
`mac` vérifie l'app du .dmg comme le fera l'installeur des apps installées (`codesign --verify --deep
--strict`, `app/src/update/installation.ts`) : une app signée ad hoc qui ne s'y vérifie pas
arrête le run, au lieu de partir vers des apps qui refuseraient de s'y mettre à jour. Un jeu de secrets incomplet n'est
pas un chemin : il arrête le run.

C'est le seul chemin de publication : un tag `app-v*` poussé à la main ne publie rien. Il devient la
base du merge suivant — pousser `app-v1.1.0` fait publier `app-v1.1.1` au prochain merge qui change
l'app : c'est ainsi qu'on monte une version majeure. Une version mineure se monte seule : la release
d'un epic (PR mergée depuis `epic/*`) passe `--minor` au décideur. Le journal des changements est ces
notes de release, plus `CHANGELOG.md`. Les publications passent une à une
(`concurrency`) ; un run annulé ou échoué ne perd rien, puisque le suivant compare au dernier tag
publié. `workflow_dispatch` rejoue la décision à la main, sur `main` seulement.

### Signer, notariser

C'est le chemin signé (#1441). Les jobs `mac` et `windows` ont leurs étapes **« Signature (Mac) »** et
**« Signature (Windows) »**, avant que leurs fichiers ne partent vers la release ; sans secret, elles
sont sautées (chemin non signé : le `.dmg` est signé ad hoc, l'installeur Windows ne l'est pas). À la main, sur un Mac qui a un certificat **Developer ID Application** et un profil de
`xcrun notarytool store-credentials <profil> …` :

```sh
npm --prefix app run dist -- --identite "Developer ID Application: Nom (ABCDE12345)" --notariser <profil>
```

L'app est signée binaire par binaire (runtime durci, horodatage, droits de `droits.plist`), notarisée,
agrafée ; puis le `.dmg` est signé, notarisé et agrafé à son tour. Une notarisation qu'Apple n'accepte
pas fait échouer la construction. Avec `--identite` seul (ou `BRIGADE_SIGN_IDENTITY`), l'app est signée
mais pas notarisée. À côté du `.dmg` s'écrit **`latest-mac.yml`** — version, nom, taille et sha512 du
`.dmg`, le format qu'un updater de type electron-updater lit.

## Ce qu'il porte

`verifier-plist.ts <Brigade.app>` lit les `Info.plist` d'un paquet et sort en 1 si son nom n'est pas `Brigade` ; la construction le joue avant de signer.

Le `.dmg` porte `Brigade.app` et un lien vers Applications, où la glisser.

| Chemin dans `Brigade.app/Contents/` | Quoi |
|---|---|
| `MacOS/Brigade`, `Frameworks/` | l'Electron officiel ; l'exécutable, les dossiers et exécutables des auxiliaires (`Brigade Helper (GPU).app`…) et leurs `Info.plist` portent `Brigade` et `com.github.benomite.brigade…` : c'est le nom que macOS montre pour l'activité d'arrière-plan, et Electron cherche ses auxiliaires sous le nom de l'exécutable principal. `verifier-plist.ts` le contrôle avant la signature, sans Mac |
| `Info.plist` | celui d'Electron, au nom de l'app : `Brigade`, `com.github.benomite.brigade`, l'icône `Brigade.icns`, la version construite |
| `Resources/Brigade.icns` | l'icône de l'app (`icones/Brigade.icns`) ; celle d'Electron n'y est plus |
| `Resources/app/` | `src/`, le `package.json` de l'app (sans scripts ni dépendances de dev) et ses dépendances de production ; node-pty n'y garde que ce qui est compilé pour darwin-arm64 |
| `Resources/runtime/` | `src/` et `package.json` du runtime, à la version construite — celle que la station dit d'elle |
| `Resources/node/bin/brigade-node` | le `node` qui joue la station, renommé et signé sous `com.github.benomite.brigade.node` : il ne garde ni le nom ni la signature de la Node.js Foundation |

Construite sans identité, l'app est **signée ad hoc** (`codesign --sign -`), pas par un développeur identifié : Apple
Silicon ne lance aucun binaire sans signature, et celle d'Electron ne tient plus une fois l'app
renommée.

## Ce que l'app installée fait autrement

Le code est le même ; seuls changent les chemins (`app/src/locations.ts`). L'app se sait
installée quand ses sources sont `Resources/app/src` du paquet qui la joue.

- **Sa station** est le runtime de `Resources/runtime/`, jouée par `Resources/node/bin/node` —
  jamais un `node` de la machine. Elle cuit comme celle de l'app lancée depuis le dépôt.
- **Son PATH.** Ouverte depuis le Finder, une app n'a que le PATH du système. L'app installée lit
  au lancement celui du shell de connexion du chef (`$SHELL -ilc`, dix secondes au plus), y ajoute
  ceux d'Homebrew et de `claude` (`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`…), puis le
  dossier de son `node` en dernier : `claude`, `gh` et `git` sont trouvés comme dans un terminal,
  et ce que la station lance trouve un `node` même sur une machine qui n'en a pas.
- **Ses fichiers** sont ceux de l'app du dépôt : `~/.config/brigade/` (projets, réglages,
  `station/`), lu tel quel — rien n'y est déplacé ni réécrit pour elle.
- **Pas de clone** : elle ne dit rien du retard de son code, et ne se met pas à jour par `git`.
  Elle se tient à jour sur les releases `app-v*` : elle lit leur `latest-mac.yml`, télécharge le
  `.dmg` et le vérifie, puis l'installe au geste du chef ou à son ouverture suivante
  (`app/src/update/`, et [`docs/app.md`](../../docs/app.md), « Lancer l'app »).

## Éprouver sur un Mac

Les tests (`app/test/packaging/`, `app/test/locations.test.ts`) assemblent `Brigade.app` depuis
une doublure d'Electron, vérifient ce qu'il porte, y lancent la station du paquet par l'enveloppe
de l'app, et jouent la construction du `.dmg` sur des doublures de `codesign`, `otool` et `hdiutil`.
Ils ne remplacent pas l'essai sur un Mac, de préférence un compte sans clone ni `node` :

1. `npm --prefix app run dist`, puis ouvrir le `.dmg` et glisser Brigade dans Applications.
2. Copié depuis un autre Mac (AirDrop, téléchargement), le `.dmg` porte la quarantaine : macOS
   refuse d'ouvrir une app qui n'est pas signée par un développeur identifié. Réglages Système →
   Confidentialité et sécurité → « Ouvrir quand même », ou
   `xattr -dr com.apple.quarantine /Applications/Brigade.app`. Construit sur ce Mac, il s'ouvre.
3. Ouverte : les espaces, l'accueil, « Stations » où cet ordinateur apparaît comme station, l'ajout
   d'un projet ; les projets et réglages de `~/.config/brigade/` sont ceux de l'app du dépôt.
4. Un ticket servi par cette station va jusqu'à sa PR, ou à un résultat clair, comme depuis le dépôt.

Ce que la station dit s'écrit sur la sortie de l'app : lancée par
`/Applications/Brigade.app/Contents/MacOS/Brigade` dans un terminal, on le lit.

# L'APK Android

Un APK installable (`adb install`, ou ouvert depuis le téléphone) : l'enveloppe
[Capacitor](https://capacitorjs.com) d'[`app/android/`](../android/) autour de **la même vue que
l'app desktop**, `app/src/vue/`, posée telle quelle à chaque construction — le dépôt n'en garde
aucune copie. Ni file, ni mises à jour : sur Android, la vue s'ouvre, sans projet, derrière un pont
d'attente (plus bas), qui sait connecter le téléphone à GitHub (#2500).

## Construire l'APK

Depuis un clone, sur Linux ou macOS, une seule commande :

```sh
node app/packaging/android.ts
```

écrit **`app/packaging/construit/Brigade-<version>.apk`** (ignoré par git) et dit son chemin :

```
brigade: Android app built — app/packaging/construit/Brigade-0.20261020.150000+gc9ccfe9.apk (version 0.20261020.150000+gc9ccfe9, debug-signed)
```

### Prérequis

| Prérequis | Version | Où la commande le cherche |
|---|---|---|
| Node, et son `npm` | 26 au moins (`engines` de l'app) | celui qui lance la commande |
| un JDK | 21 (de 21 à 24 : Capacitor 8 compile en Java 21, Gradle 8.14 ne tourne pas au-delà de 24) | `$JAVA_HOME/bin/java`, sinon le `java` du PATH |
| le SDK Android | sa plateforme **android-36** (`sdkmanager "platforms;android-36"`) ; les build-tools qu'Android Gradle Plugin réclame sont posés par lui si les licences sont acceptées (`sdkmanager --licenses`) | `$ANDROID_HOME`, sinon `$ANDROID_SDK_ROOT` |
| le réseau | le registre npm, `services.gradle.org` (Gradle, au premier lancement), Google Maven et Maven Central (les dépendances de Gradle) | — |

Ils sont vérifiés **avant tout** : s'il en manque, la commande s'arrête (code 2), sans rien écrire,
en les nommant tous, chacun avec de quoi le poser :

```
brigade: APK not built — missing prerequisites:
  - a JDK 21: no `java` found (JAVA_HOME is not set, and none is on the PATH) — install a JDK 21 and set JAVA_HOME to it
  - the Android SDK: ANDROID_HOME is not set — install the Android SDK (with `sdkmanager "platforms;android-36"`) and set ANDROID_HOME to it
```

Les dépendances de l'app (`app/node_modules`, où la vue prend xterm) sont posées par la commande si
elles manquent (`npm ci --ignore-scripts --prefix app`, sans le binaire d'Electron).

| Option (`node app/packaging/android.ts <option>`) | Sans elle |
|---|---|
| `--version <v>` | `0.<AAAAMMJJ>.<HHMMSS>+g<commit>`, comme le `.dmg` : c'est la `versionName` de l'APK |
| `--sortie <dossier>` | `app/packaging/construit/` |

Codes de sortie : 0 construit, 1 la construction a échoué (la sortie de `npm`, de `cap` ou de Gradle
dit pourquoi), 2 refus — option invalide, prérequis manquant ou, avec `--release`, clé de release
absente : rien n'est écrit.

### Ce que fait la commande

1. Elle vérifie les prérequis.
2. `npm ci` dans `app/android/` : Capacitor, à la version de son verrou.
3. Elle pose `app/android/www/` (ignoré par git) : `src/vue/`, copié d'`app/src/vue/` ; ce que la vue
   charge de `node_modules` (les fichiers d'xterm que nomme son `index.html`), au même chemin relatif
   que dans l'app ; l'entrée que Capacitor réclame à sa racine (`app/android/web/index.html`) ; et
   `android/pont.js`, le pont d'attente.
4. `cap sync android` : `www/` est copié dans le projet Gradle, avec la configuration de Capacitor.
5. `./gradlew assembleDebug` (`assembleRelease` avec `--release`) dans `app/android/natif/`, puis l'APK est copié dans `--sortie`.

Rien n'y est pris « au plus récent » — à une même version du dépôt, les mêmes outils :

| Quoi | Version | Épinglé dans |
|---|---|---|
| Capacitor (`@capacitor/android`, `core`, `cli`) | 8.5.3 | `app/android/package.json` et son verrou |
| Gradle | 8.14.3, vérifié par sa somme SHA-256 | `app/android/natif/gradle/wrapper/gradle-wrapper.properties` |
| Android Gradle Plugin | 8.13.0 | `app/android/natif/build.gradle` |
| SDK visé, compilé, minimal | 36, 36, 24 (Android 7) | `app/android/natif/variables.gradle`, avec les versions d'AndroidX |
| OkHttp (le WebSocket de `Terminal.java`) | 4.12.0 | `app/android/natif/variables.gradle` |
| WebView minimale | 89 (les `importmap` de la vue) | `app/android/capacitor.config.json` |

Sans `--release`, l'APK est **de debug** : signé par la clé de debug du SDK (`~/.android/debug.keystore`,
créée par Gradle au premier besoin), il s'installe tel quel, mais pas sur un store, et deux machines le
signent de deux clés différentes — Android ne l'installe pas par-dessus un autre. Il n'est jamais publié :
la release est construite avec `--release`. Sa `versionCode` suit celle de `build.gradle` (voir « Une mise à jour qui garde les données »).

## Une mise à jour qui garde les données

Android installe un APK par-dessus l'ancien, connexion à GitHub et projets conservés, à trois conditions :
même identifiant d'app, même clé de signature, `versionCode` plus haute. Le dépôt les tient ainsi :

- l'identifiant, `com.github.benomite.brigade`, est dans `natif/app/build.gradle`, `capacitor.config.json`
  et `strings.xml` ; `packaging/android-stable.json` en garde la valeur fixe ;
- la `versionCode` de `build.gradle` monte d'au moins un à chaque release ;
- une release (`./gradlew assembleRelease`) est signée par `signingConfigs.release`, qui lit la clé de
  l'environnement — `BRIGADE_KEYSTORE_FILE`, `BRIGADE_KEYSTORE_PASSWORD`, `BRIGADE_KEY_ALIAS`,
  `BRIGADE_KEY_PASSWORD`, posées par la CI depuis ses secrets (« La clé de release ») — et refuse de se construire sans elles.
  Aucune clé ni mot de passe n'est versionné ;
- le manifeste demande `android.permission.REQUEST_INSTALL_PACKAGES` et déclare un `FileProvider`
  (`${applicationId}.fileprovider`, chemins de `file_paths.xml`, dont `updates/` du cache) pour ouvrir
  l'APK téléchargé avec l'installeur du système.

```sh
node app/packaging/android-stable.ts                                # sort 0 et dit l'id, la versionCode, la source de la clé
node app/packaging/android-stable.ts --previous-version-code <n>   # échoue si la versionCode n'est pas > n
```

Il sort 1, en disant ce qui a bougé, si l'identifiant ou la configuration de signature change, si la
`versionCode` n'augmente pas, si la permission ou le fournisseur manque, ou si une clé est versionnée.
Les tests : `app/test/packaging/android-stable.test.ts`.

## La clé de release

Chaque APK publié est signé de **la même clé**, gardée dans deux secrets de la CI, jamais dans le dépôt :
`ANDROID_KEYSTORE` (le magasin PKCS12, en base64) et `ANDROID_KEYSTORE_PASSWORD` (son mot de passe, qui
est aussi celui de la clé, d'alias `brigade`). Le job `android` de `publier-app` les décode et les passe à
`node app/packaging/android.ts --release`.

La créer et la poser est un geste, une fois, pour le propriétaire du dépôt — un JDK (`keytool`) et `gh`,
connecté en admin du dépôt :

```sh
node app/packaging/android-key.ts --repo benomite/brigade
```

Il crée la clé (RSA 4096, valable 27 ans), pose les deux secrets, et en garde une copie, avec son mot de
passe, dans `~/.brigade/android-release-key/` (ou `--garder <dossier>`) : gardez-la à l'abri, hors de
tout dépôt — elle seule refait les secrets s'ils se perdent. Il refuse, sans rien créer, si le dépôt a
déjà `ANDROID_KEYSTORE` : une autre clé obligerait chaque téléphone à désinstaller l'app encore une fois.

Sans ces secrets, rien n'est signé d'une clé jetable : le job `android` échoue, son annotation et
`android.ts` disent que la clé manque et quelle commande la crée, et l'app n'est pas publiée
(`alerter` ouvre son issue).

**Une dernière désinstallation.** Les APK publiés avant cette clé étaient signés d'une clé de debug,
une autre à chaque runner : Android refuse d'installer la première release signée de la clé stable
par-dessus. Pour elle seule, désinstallez l'app, installez la nouvelle, et connectez-vous à GitHub une
dernière fois. Aucune release ne le demande après elle : chacune s'installe par-dessus la précédente,
connexion à GitHub et projets gardés.

## Ce que porte `app/android/`

| Chemin | Quoi |
|---|---|
| `capacitor.config.json` | l'identifiant de l'app, `com.github.benomite.brigade`, et son nom, `Brigade` — les mêmes que ceux du Mac ; la page où elle s'ouvre, `src/vue/index.html` |
| `package.json`, `package-lock.json` | Capacitor, épinglé |
| `web/index.html` | l'entrée que Capacitor réclame à la racine ; ouverte quand même, elle renvoie à la vue |
| `web/pont.js` | le pont d'attente, et la connexion du téléphone à GitHub |
| `natif/` | le projet Gradle (le gabarit de Capacitor 8.5.3) : `applicationId` et `app_name` y sont redits, `MainActivity`, `Pont.java`, `Coffre.java`, `Terminal.java` et `Empreinte.java` dans `com.github.benomite.brigade` |

`www/`, `node_modules/`, et ce que `cap sync` et Gradle écrivent dans `natif/` (`capacitor.settings.gradle`,
`app/capacitor.build.gradle`, `capacitor-cordova-android-plugins/`, `app/src/main/assets/`, `build/`)
sont ignorés par git : la commande les repose à chaque construction. Pour ouvrir le projet dans
Android Studio, la construire une fois, puis ouvrir `app/android/natif/`.

## Le pont d'attente

Sur le desktop, la vue reçoit `window.brigade` de `app/src/preload.cjs`, et derrière lui le process
principal d'Electron, qui lit les projets, lance les terminaux, joint les stations. Sans lui, la vue
s'arrête dès son chargement. Sur Android il n'y a pas de process principal : `app/android/web/pont.js`
le remplace, injecté par `Pont.java` au début de chaque document de l'app, avant ses scripts.

- `demarrage` rend ce que le process principal rendrait — palettes, onglets, gestes, libellés, lus à
  la construction dans les modules d'`app/src/` (`demarrageDuPont`, dans `android.ts`), jamais
  recopiés —, une liste de projets vide, et `telephone` : `github`, le compte sous lequel le téléphone
  est connecté à GitHub (#2500) — aucun sur une installation neuve, et la vue s'ouvre sur l'écran de
  connexion (`app/src/vue/connection-github/connection-github.js`) ; connecté, les projets de la dernière liste lue sur GitHub
  et l'état de sa lecture (`liste`).
- `seConnecterAGitHub` mène le « device flow » de GitHub par le HTTP natif de Capacitor
  (`CapacitorHttp`) — github.com ne répond pas à une WebView (CORS) — : il demande un code à usage
  unique, ouvre la page où le taper dans le navigateur du téléphone (`Pont.java`, `ouvrir`), et rend
  le code à la vue ; puis il demande à GitHub, au pas que GitHub donne, si le chef l'a tapé, et la fin
  arrive à la vue par `surConnexionGitHub`. Le jeton est gardé dans le coffre du téléphone (`Coffre.java`,
  chiffré par une clé du Keystore d'Android), le compte dans le stockage de l'app ; la vue ne voit jamais
  le jeton. L'App OAuth est celle de la GitHub CLI (`CLIENT_GITHUB`), que le desktop emploie déjà par
  `gh auth login`. `ouvrirLaPage` rouvre la page de GitHub, et nulle autre.
- Connecté, `faits`, `tous`, `regarder` et `relireBox` lisent les projets du chef, le rail et TODO de
  chacun sur GitHub seul (#2501) : la lecture d'`app/src/read-github-phone.ts`, celle du desktop,
  avec le jeton du coffre, par le même HTTP natif, à `api.github.com` et nulle part ailleurs. Aucune
  station n'est lue : pas connecté, le téléphone ne lit rien.
- Connecté, `repondreCarte` écrit le geste du chef sur GitHub seul (#2502) : répondre à une carte de TODO, par le code
  d'écriture du desktop (`app/src/actions-github-phone.ts`, posé à `www/src/gestes-github-telephone.js`),
  avec le jeton du coffre, par le même HTTP natif. Aucune station n'est jointe pour un geste.
- Aucun appairage ne se tire : ni code, ni lecteur de QR, ni lien `brigade://pair`, ni http en clair — le téléphone ne parle
  qu'à GitHub, en https.
- `joindreLeTerminal`, `envoyerAuTerminal` et `fermerLeTerminal` ouvrent le terminal d'une station (#6671) : `Terminal.java`
  ouvre un WebSocket `wss://<adresse>:<port>/second/<projet>` en TLS, que `Empreinte.java` épingle à
  l'empreinte du certificat que la station publie dans son gist (`terminal.json`) — un certificat qui n'est pas
  celui-là est refusé. `joindreLeTerminal({addresses, port, fingerprint, project})` rend `{connexion}` ou `{echec}`, et essaie chaque adresse dans l'ordre,
  trois secondes chacune, avec `Authorization: Bearer <le jeton du coffre>` : le natif lit le jeton dans le coffre
  (`Coffre.java`), il ne passe ni par la vue ni par `pont.js`, et n'est écrit nulle part de nouveau. Les trames
  sont du JSON (`input`, `resize` du téléphone ; `output`, `exit` de la station). La vue reçoit `surTrameDuTerminal` et
  `surFinDuTerminal`, dont l'échec est `unreachable`, `wrong-fingerprint`, `credential-refused` (401) ou
  `project-not-served` (404). Ces méthodes sont déclarées, optionnelles, dans `app/src/vue/bridge.d.ts` ; `preload.cjs` ne
  les pose pas, et le desktop garde son terminal local.
- `ajouter` refuse, en disant que ce téléphone ne lit encore aucun projet.
- Un abonnement (`sur…`) ne reçoit rien ; tout autre geste ne fait rien et ne rend rien.

Le tableau de la cuisine d'un projet se lit de GitHub, sans station (`ouvrirLaLectureGitHub`,
`app/src/read-github-phone.ts`, posé à `www/src/lecture-github-telephone.js` par
`poserLesModules`) : les projets dans les gists des stations du chef, puis le module du desktop
(`app/src/board/`), la demande portée par `CapacitorHttp`,
avec le jeton GitHub que garde le coffre du téléphone (`Coffre.java` : chiffré par une clé du Keystore
d'Android, qui ne sort pas du téléphone).

## Éprouver

Les tests (`app/test/packaging/android.test.ts`) vérifient, sans JDK ni SDK : les prérequis nommés
quand ils manquent (la commande lancée sur une machine qui n'en a aucun), l'identifiant et le nom
déclarés, les versions épinglées, qu'aucun fichier d'`app/src/` n'est recopié dans `app/android/`,
la vue posée et chacun des chemins qu'elle charge, et le pont d'attente — sa connexion à GitHub jouée
contre un faux pont natif, et ses méthodes de terminal. L'épinglage du certificat (`app/test/phone/terminal-pinning.test.ts`) se joue contre un serveur
local au certificat auto-signé quand la machine a un JDK et `openssl`. L'APK lui-même se construit
et s'ouvre sur un émulateur en CI, par cette même commande. À la main, avec un émulateur ou un
téléphone branché :

```sh
node app/packaging/android.ts
adb install -r app/packaging/construit/Brigade-<version>.apk
adb shell am start -n com.github.benomite.brigade/.MainActivity
```

L'app s'ouvre sur « Add a project ». Ce que dit la vue se lit dans `chrome://inspect` (l'APK de
debug laisse inspecter sa WebView), et ce que dit l'enveloppe dans `adb logcat -s Capacitor Capacitor/Brigade`.
