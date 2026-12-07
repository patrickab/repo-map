/**
 * The grammar of the repository map: the map path rule and a fact's text (stamp and cites). Pure, no I/O.
 * Provides the shape contract `map-facts` (storage-and-staleness) the read, render and write modules rely on.
 */

export const MAP_DIRECTORY = "map";
const SEGMENT = /^[A-Za-z0-9._-]+$/;
// A file has an extension, or is one of the usual extensionless names.
const FILE_REFERENCE = /((?:[\w./-]+\.\w+|(?:[\w./-]*\/)?(?:Makefile|Dockerfile))):\d+/g;
const COMMIT_STAMP = /^\(explored at ([0-9a-f]+)\)\s*$/;

/** `map/<area>/<subject>` of `path` (`map/` added when missing); null for anything else. */
export function mapPathOrNull(path: string): string | null {
  const trimmed = path.trim().replace(/^\/+/, "");
  const full = trimmed.startsWith(`${MAP_DIRECTORY}/`) ? trimmed : `${MAP_DIRECTORY}/${trimmed}`;
  const segments = full.split("/");
  const isValidSegment = (segment: string) => SEGMENT.test(segment) && segment !== "." && segment !== "..";
  const isValid = segments.length === 3 && segments.every(isValidSegment);
  return isValid ? full : null;
}

/** `map/<area>/<subject>` of `path`; throws for anything else. */
export function mapPath(path: string): string {
  const full = mapPathOrNull(path);
  if (full === null) {
    throw new Error(`map path ${JSON.stringify(path)} must be map/<area>/<subject>, each segment of A-Z a-z 0-9 . _ -`);
  }
  return full;
}

/** `text` with the stamp of `commit` as its last line. */
export function stampedText(text: string, commit: string): string {
  return `${text.trimEnd()}\n(explored at ${commit})`;
}

/** The commit of the stamp on the last line of `text`; null without one. */
export function stampCommit(text: string): string | null {
  const lastLine = text.split("\n").at(-1) ?? "";
  return COMMIT_STAMP.exec(lastLine)?.[1] ?? null;
}

/** The distinct files `text` cites as `<file>:<line>`, in order of first appearance. */
export function citedFiles(text: string): string[] {
  const cites = Array.from(text.matchAll(FILE_REFERENCE), (match) => match[1] as string);
  return [...new Set(cites)];
}
