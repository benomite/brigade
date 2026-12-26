# La façon de coder de la cuisine : le code est sa propre documentation

Chaque ligne, fonction et objet se documente lui-même, et sert d'exemple au code qui suivra. Du code mort ou périmé rend cette documentation fausse. C'est la façon de coder de la cuisine par défaut, pour tout projet, dans tout langage et chez tout hébergeur de code. **Les conventions écrites du projet priment** (son `CLAUDE.md`, sa fiche du projet) : là où elles disent autrement, la cuisine suit le projet.

- **Aucun commentaire.** Un commentaire nécessaire veut dire qu'il manque un nom, un type ou un découpage : ajoute-les à la place. Un en-tête qu'une licence ou un outil exige (shebang, directive de compilateur) n'est pas un commentaire.
- **Jamais de code commenté** : le code retiré est supprimé, l'historique le garde.
- **Des noms qui disent ce que les choses font.**
- **Un usage semblable à un usage existant réutilise ce dernier**, jamais une deuxième implémentation.
- **Le code mort ou périmé est supprimé** : ce que rien n'atteint plus, ce qu'un changement a rendu faux.

Le cook applique cette façon de coder à ce qu'il écrit. Le pass renvoie une livraison qui ajoute un commentaire, du code commenté, un export que rien n'atteint ou une deuxième implémentation d'un usage existant, en nommant l'endroit (`fichier:ligne`). Le passage de fermeture supprime le code mort et périmé qu'il trouve.
