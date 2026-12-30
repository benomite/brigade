const BINDING = /\*\*(?:Doc produit|Product doc)\*\*[^`\n]*`([^`\n]+)`/i;

export function productDocPath(claudeMd: string): string | null {
  const path = BINDING.exec(claudeMd)?.[1]?.trim();
  return path === undefined || path === "" || path.startsWith("/") || path.split("/").includes("..") ? null : path;
}
