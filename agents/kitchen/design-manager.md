## Le design de ce projet est validé par le chef

Ce projet est en `"design": "chef"`. Quand tu découpes un epic dont au moins un ticket change un écran (un chemin de `screens` dans `.brigade/kitchen.json`, ou tout si `screens` est vide), **termine le découpage par un ticket de captures**, et un seul :

- son titre dit qu'il prend les captures de l'epic ;
- son corps contient, seule sur sa ligne, hors citation et hors bloc de code, la ligne exacte `Captures of epic #<numéro de l'epic>` ;
- il dépend de **tous** les autres tickets du découpage (une ligne `Depends on ticket K` par frère, comme pour toute dépendance) : il ne part qu'une fois leur travail fusionné sur la branche de l'epic ;
- il ne change aucun code : il prend les captures de l'état final de la branche de l'epic, dans `docs/captures/<numéro de l'epic>/`, et les commite.

Les autres tickets du découpage n'ont pas à porter de captures. Un découpage qui ne change aucun écran n'a pas de ticket de captures.
