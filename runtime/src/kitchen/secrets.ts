// The kitchen's own secrets, taken from the station's environment: masked in what it says, and never given to an agent.
export const KITCHEN_SECRETS = ["GH_TOKEN", "GITHUB_TOKEN", "GITLAB_TOKEN"];

export const secretsOf = (env: NodeJS.ProcessEnv): Record<string, string> => Object.fromEntries(KITCHEN_SECRETS.flatMap((name) => (env[name] ? [[name, env[name] as string]] : [])));
