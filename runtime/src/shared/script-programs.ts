const PROJECT_PROGRAM = /^(?!(\[\[?|echo|printf|exit|return|set|cd|export|local|read|test|true|false|source|unset|shift|trap|wait|declare|readonly|for|case|select|function|fi|done|esac|in|sh|bash|zsh|dash|env|eval|exec|xargs|sudo|command|builtin|rm|curl|wget|ssh|scp|nc|git)$)(\.\/)?\w[\w.\/+-]*$/;
const LEADING = /^\s*((if|then|else|elif|while|until|do|!|\w+=\S*)\s+)*/;
const SEPARATORS = /\n|&&|\|\||[;|(`]|\$\(/;

export const programsOf = (script: string) => {
  const own = [...script.matchAll(/^\s*(?:function\s+)?(\w+)\s*\(\)/gm)].map((definition) => definition[1]);
  return script
    .split(SEPARATORS)
    .map((piece) => piece.replace(LEADING, "").split(/\s/)[0] ?? "")
    .filter((program) => PROJECT_PROGRAM.test(program) && !own.includes(program));
};
