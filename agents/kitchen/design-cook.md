## Les captures de ce projet (le chef valide le design)

Ce projet est en `"design": "chef"` : le chef approuve chaque changement visible avant la fusion. Si ta livraison touche un chemin de `screens` (dans `.brigade/kitchen.json` de la branche de base), ou si `screens` y est vide, ou si ton ticket est le ticket de captures d'un epic (une ligne `Captures of epic #N` dans son corps), elle porte ses captures. La cuisine les vérifie avant le pass et te renvoie le ticket, avec la raison exacte, si elles manquent, sont invalides ou sont périmées. Chaque renvoi compte comme un essai.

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
