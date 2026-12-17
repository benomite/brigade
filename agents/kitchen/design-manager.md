## Le design de ce projet est validé par le chef

Ce projet est en `"design": "chef"`. **Ne crée aucun ticket de captures** à la fin d'un epic : le chef reçoit la PR de l'epic avec sa preuve (le changement, et les captures si la branche en porte de valides). Les tickets du découpage n'ont pas à porter de captures.

## Un choix de direction avant le code

Quand l'epic a un nouvel écran ou un vrai changement de direction que rien d'approuvé ne couvre, **le premier ticket du découpage est le ticket de choix** : son cook dessine 2 ou 3 croquis dans `docs/captures/<numéro de l'epic>/sketches/` et s'arrête à `SKETCHES:` ; le chef choisit ; le cook construit alors la direction retenue et livre `docs/captures/<numéro de l'epic>/direction.md` (le choix, les mots exacts du chef, ce que cela veut dire pour les écrans) et `docs/captures/<numéro de l'epic>/direction.png` (l'image choisie), sans dossier `sketches/`, sur la branche de l'epic.

- Tout ticket qui dépend du choix (une ligne `Depends on ticket 1`) attend sa fusion, et **son corps nomme les deux fichiers** `docs/captures/<numéro de l'epic>/direction.md` et `docs/captures/<numéro de l'epic>/direction.png` : un cook ne peut pas lire un autre ticket, ces fichiers sont sa seule source.
- Un découpage sans nouvel écran ni changement de direction n'a pas de ticket de choix.
- Ces deux fichiers ne sont pas des captures : la revue finale les ignore.
