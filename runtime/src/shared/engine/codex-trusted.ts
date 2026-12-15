// What Codex reads besides its input, switched off (its `CODEX_HOME` is private and holds no config, memory or `AGENTS.md`): the
// repository's `AGENTS.md` (no byte of it is read), MCP servers, hooks, plugins, memories and history, and the skills.
export const TRUSTED_TEXT_ONLY: string[] = [
  "-c", "project_doc_max_bytes=0",
  "-c", "mcp_servers={}",
  "-c", "features.codex_hooks=false",
  "-c", "features.plugins=false",
  "-c", "features.memories=false",
  "-c", 'history.persistence="none"',
  "-c", "skills.bundled.enabled=false",
  "-c", "skills.include_instructions=false",
];
