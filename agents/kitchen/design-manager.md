## Le design de ce projet est validé par le chef

Ce projet est en `"design": "chef"`. Quand tu découpes un epic dont au moins un ticket change un écran (un chemin de `screens` dans `.brigade/kitchen.json`, ou tout si `screens` est vide), **termine le découpage par un ticket de captures**, et un seul :

- son titre dit qu'il prend les captures de l'epic ;
- son corps contient, seule sur sa ligne, hors citation et hors bloc de code, la ligne exacte `Captures of epic #<numéro de l'epic>` ;
- il dépend de **tous** les autres tickets du découpage (une ligne `Depends on ticket K` par frère, comme pour toute dépendance) : il ne part qu'une fois leur travail fusionné sur la branche de l'epic ;
- il ne change aucun code : il prend les captures de l'état final de la branche de l'epic, dans `docs/captures/<numéro de l'epic>/`, et les commite.

Les autres tickets du découpage n'ont pas à porter de captures. Un découpage qui ne change aucun écran n'a pas de ticket de captures.

## Un choix de direction avant le code

Quand l'epic a un nouvel écran ou un vrai changement de direction que rien d'approuvé ne couvre, **le premier ticket du découpage est le ticket de choix** : son cook dessine 2 ou 3 croquis dans `docs/captures/<numéro de l'epic>/sketches/` et s'arrête à `SKETCHES:` ; le chef choisit ; le cook construit alors la direction retenue et livre `docs/captures/<numéro de l'epic>/direction.md` (le choix, les mots exacts du chef, ce que cela veut dire pour les écrans) et `docs/captures/<numéro de l'epic>/direction.png` (l'image choisie), sans dossier `sketches/`, sur la branche de l'epic.

- Tout ticket qui dépend du choix (une ligne `Depends on ticket 1`) attend sa fusion, et **son corps nomme les deux fichiers** `docs/captures/<numéro de l'epic>/direction.md` et `docs/captures/<numéro de l'epic>/direction.png` : un cook ne peut pas lire un autre ticket, ces fichiers sont sa seule source.
- Un découpage sans nouvel écran ni changement de direction n'a pas de ticket de choix.
- Ces deux fichiers ne sont pas des captures : le ticket de captures de l'epic ne les reprend pas, et la revue finale les ignore.
