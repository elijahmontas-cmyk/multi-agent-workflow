// Path helpers for owned_files overlap checks.

/** Normalizes a repo-relative path: forward slashes, no leading "./", no trailing "/". */
export function normalizePath(p: string): string {
  let out = p.trim().replace(/\\/g, "/");
  while (out.startsWith("./")) out = out.slice(2);
  out = out.replace(/\/{2,}/g, "/");
  while (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

/**
 * Two owned_files entries overlap when they are the same path, or when one is a
 * directory that contains the other (the rule in orchestrator.md, Plan step 2).
 */
export function pathsOverlap(a: string, b: string): boolean {
  const x = normalizePath(a);
  const y = normalizePath(b);
  if (x === y) return true;
  return y.startsWith(`${x}/`) || x.startsWith(`${y}/`);
}

/** Every pair of entries, one from each list, that overlaps. */
export function overlappingPaths(a: readonly string[], b: readonly string[]): [string, string][] {
  const out: [string, string][] = [];
  for (const x of a) {
    for (const y of b) {
      if (pathsOverlap(x, y)) out.push([x, y]);
    }
  }
  return out;
}
