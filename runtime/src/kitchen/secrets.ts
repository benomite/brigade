
export const secretsOf = (env: NodeJS.ProcessEnv): Record<string, string> => Object.fromEntries(["GH_TOKEN", "GITHUB_TOKEN", "GITLAB_TOKEN"].flatMap((name) => (env[name] ? [[name, env[name] as string]] : [])));
