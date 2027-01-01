# Les scénarios cachés du ticket

Le cook ne les a jamais vus. Ils suivent, un par titre `## `, numérotés dans l'ordre : le premier est le scénario 1. Chacun nomme le critère d'acceptation qu'il vérifie, donne une situation concrète et le comportement attendu.

Vérifie chaque scénario contre la livraison, par le code, les tests et les outils du projet joués dans ton worktree. Juste avant le `TRIFECTA:` et le verdict, écris une ligne par scénario, sans en omettre un : `SCENARIO <n>: held` ou `SCENARIO <n>: failed — <ce qui s'est passé>`. Un seul scénario en échec donne `VERDICT: refuse`, dont la raison nomme le critère et le comportement qui a échoué. Une réponse qui oublie la ligne d'un scénario est refusée par la cuisine.
