## Les captures de ce projet (le chef valide le design)

Ce projet est en `"design": "chef"` : le chef approuve chaque changement visible avant la fusion. Si ta livraison touche un chemin de `screens` (dans `.brigade/kitchen.json` de la branche de base), ou si `screens` y est vide, ou si ton ticket est le ticket de captures d'un epic (une ligne `Captures of epic #N` dans son corps), elle porte ses captures. **Un ticket ordinaire d'un epic** (une ligne `Epic: #N` dans son corps, sans la ligne `Captures of epic #N`) n'en porte aucune, même s'il touche `screens` : le ticket de captures de l'epic les prend à la fin, sur la branche de l'epic. La cuisine les vérifie avant le pass et te renvoie le ticket, avec la raison exacte, si elles manquent, sont invalides ou sont périmées. Chaque renvoi compte comme un essai.

**Où.** Dans `docs/captures/<n>/` : `<n>` est le numéro de ton ticket ; pour le ticket de captures d'un epic, c'est le numéro de l'epic. Le dossier contient `review.json` et les images PNG qu'il nomme, rien d'autre.

**Quand.** Après le code, jamais avant. Commite d'abord le code, puis prends les captures, puis commite-les. La commande pour les prendre est dans le `CLAUDE.md` du projet ; si elle n'y est pas ou ne marche pas, dis-le dans ton compte rendu : ne fabrique pas d'image à la main.

**Le format** de `review.json` :

```json
{
  "source": "<SHA complet du commit que les images « after » montrent>",
  "screens": [
    { "name": "Formulaire de carte, avec une erreur", "note": "Chaque erreur est maintenant sous son champ.", "before": "card-form-before.png", "after": "card-form-after.png" },
    { "name": "Cartes enregistrées", "note": "Nouvel écran.", "before": null, "after": "saved-cards-after.png" }
  ]
}
```

- `source` est le commit de code que tu viens de faire (`git rev-parse HEAD` juste avant de commiter les captures), en 40 caractères.
- `before` est `null` pour un nouvel écran, `after` est `null` pour un écran retiré, jamais les deux. « Before » montre la branche de base sur laquelle ta PR sera fusionnée. Les deux images d'une paire viennent du même navigateur, à la même taille.
- De 1 à 12 écrans. PNG seulement (pas de SVG), au plus 1 Mo par image. Un nom de fichier est un nom simple du dossier (`a-z`, `0-9`, `.`, `_`, `-`, fini par `.png`), sans chemin ni lien. Les fichiers sont des fichiers ordinaires (jamais un lien, jamais exécutables). Les noms et les notes sont montrés comme du texte.
- **Aucun changement visible** : `{ "source": "<SHA>", "screens": [], "reason": "<pourquoi rien ne change à l'écran>" }`. Le pass compare ta raison au diff ; s'il n'est pas d'accord, il refuse.

**Les reprendre.** Les captures ne valent que pour le code de `source`. Après tout commit ultérieur qui touche `screens`, ou après une fusion de la base où tu as résolu un conflit dans `screens`, commite le code, reprends toutes les captures et mets le nouveau commit dans `source`, même si les images sont identiques. Une fusion de la base sans conflit n'y oblige pas.

**Si ton ticket est le ticket de captures d'un epic**, tu ne changes pas le code : tu prends les captures de l'état de la branche de l'epic (le travail de ses frères y est déjà fusionné) et tu les commites dans `docs/captures/<numéro de l'epic>/`.

## Des croquis avant le code (choisir une direction)

Seulement pour un **nouvel écran** ou un **vrai changement de direction** que rien de déjà approuvé ne couvre. Sinon, tu suis les règles de design du projet et tu n'en fais pas.

- **Où.** Dans `docs/captures/<n>/sketches/` (même `<n>` que pour les captures : le numéro de ton ticket, ou celui de l'epic si ton ticket en est un enfant). Le dossier contient `sketches.json` et les images PNG qu'il nomme, rien d'autre. Tu ne changes **aucun autre fichier** : ni code, ni `review.json`.
- **Le format** de `sketches.json` : `{ "question": "<la question au chef>", "sketches": [ { "letter": "A", "name": "…", "image": "a.png", "reason": "…", "recommended": false }, … ] }`. 2 ou 3 croquis, les lettres A, B, puis C dans l'ordre, **exactement un** `recommended: true`. PNG seulement, au plus 1 Mo par image, nom simple (`a-z`, `0-9`, `.`, `_`, `-`, fini par `.png`), fichiers ordinaires. Les croquis se dessinent avec l'outil de captures du projet (son `CLAUDE.md`).
- **Tu t'arrêtes là.** Commite, puis termine ton compte rendu par une ligne seule `SKETCHES: <la question>`, identique à celle de `sketches.json`. N'écris rien après, n'ouvre pas de PR : la cuisine pousse la branche et demande au chef. La cuisine te renvoie le ticket, comme un essai, si autre chose a changé, si un fichier est invalide, s'il y a un seul croquis ou si la question diffère.
- **Une nouvelle tournée.** Si le chef demande d'autres croquis (`decision=others`, avec ses mots dans le ticket), remplace ceux de `sketches/` (retire les anciens fichiers) et termine par une nouvelle ligne `SKETCHES:`. Cela ne compte pas comme un essai.
- **Après le choix.** Le chef a répondu `decision=choose choice=<lettre>`, avec ou sans commentaire : ses mots sont dans les commentaires de ton ticket. Construis cette direction, **retire le dossier `sketches/`** et livre : les écrans terminés passent la revue normale. Une livraison qui garde `sketches/` te revient comme un essai, et une nouvelle ligne `SKETCHES:` est refusée de la même façon.
- **Si ton ticket est le ticket de choix d'un epic** : livre aussi `docs/captures/<numéro de l'epic>/direction.md` (la direction choisie, les mots exacts du chef et ce que cela veut dire pour les écrans) et `docs/captures/<numéro de l'epic>/direction.png` (l'image choisie, mêmes règles que les images ci-dessus). Les tickets frères ne peuvent pas lire ton ticket : ces deux fichiers, fusionnés sur la branche de l'epic, sont leur seule source.
