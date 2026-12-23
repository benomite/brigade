// Le masque des secrets d'un cook : chaque valeur remplacée par son nom, dans
// tout ce qu'il dit. Seul dans son module, sans rien importer : le relais d'un
// cook (`relais.ts`) l'applique, et ne doit pas charger le reste du runtime.

// Ce que le masque fait d'un texte : chaque valeur remplacée par `[secret:<nom>]`. Celui que le relais applique à ce que le cook
// dit, sans relire le fichier de la machine.
export const masqueDesSecrets = (env: Record<string, string>): ((texte: string) => string) => {
  // Chaque valeur, et la forme qu'elle prend dans un flux JSON. La plus longue
  // d'abord : une valeur qui en contient une autre est masquée entière.
  const formes = Object.entries(env)
    .flatMap(([nom, valeur]) => [...new Set([valeur, JSON.stringify(valeur).slice(1, -1)])].map((forme) => ({ nom, forme })))
    .sort((a, b) => b.forme.length - a.forme.length);
  return (texte) => formes.reduce((reste, { nom, forme }) => reste.replaceAll(forme, `[secret:${nom}]`), texte);
};
