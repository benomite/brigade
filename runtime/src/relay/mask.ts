export const secretsMask = (env: Record<string, string>): ((text: string) => string) => {
  const shapes = Object.entries(env)
    .flatMap(([name, value]) => [...new Set([value, JSON.stringify(value).slice(1, -1)])].map((shape) => ({ nom: name, forme: shape })))
    .sort((a, b) => b.forme.length - a.forme.length);
  return (text) => shapes.reduce((remains, { nom: name, forme: shape }) => remains.replaceAll(shape, `[secret:${name}]`), text);
};
