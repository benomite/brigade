export const masqueDesSecrets = (env: Record<string, string>): ((texte: string) => string) => {
  const formes = Object.entries(env)
    .flatMap(([nom, valeur]) => [...new Set([valeur, JSON.stringify(valeur).slice(1, -1)])].map((forme) => ({ nom, forme })))
    .sort((a, b) => b.forme.length - a.forme.length);
  return (texte) => formes.reduce((reste, { nom, forme }) => reste.replaceAll(forme, `[secret:${nom}]`), texte);
};
