/**
 * The texts made from the map's files: listing, rendered map, files whole, stale facts, markdown per subject.
 * Consumes MapFile of read.ts; provides the render functions of the contract `map-facts`.
 */
import { mapPathOrNull } from "./fact.ts";
import { readMap, type MapFact, type MapFile } from "./read.ts";

export const RENDERED_MAP_NOTE =
  "Current facts only, each file's in the order they were written; files by their last change, oldest first. A stale fact is left out: map_read without paths lists every file with its stale marks, map_read with paths shows a file whole.";
const NO_CURRENT_FACTS = "(no current facts)";

export interface StaleFact { path: string; id: string; text: string; reason: string }

/** A sorted copy: `updated` ascending, ties by `path` ascending. */
export function byLastChange(files: readonly MapFile[]): MapFile[] {
  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...files].sort((a, b) => compare(a.updated, b.updated) || compare(a.path, b.path));
}

/** The words of a stale fact's mark. */
export function staleReason(fact: MapFact): string {
  if (fact.commit === null) return "no stamp";
  if (fact.changed.length === 0) return "its commit is unknown here";
  return `changed ${fact.changed.join(", ")}`;
}

function factLine(fact: MapFact): string {
  return `- [${fact.id}] ${fact.text}`;
}

function heading(file: MapFile): string {
  return `${file.path} — ${file.description}`;
}

function currentFactsOldestFirst(file: MapFile): MapFact[] {
  return file.facts.filter((fact) => !fact.stale).reverse();
}

/** One line per file: path, description, fact count, and the stale mark when a fact of it is stale. */
export function mapListing(files: readonly MapFile[]): string {
  return byLastChange(files)
    .map(({ path, description, facts }) => {
      const staleCount = facts.filter((fact) => fact.stale).length;
      const line = `- ${path} — ${description} · ${facts.length} facts`;
      return staleCount === 0 ? line : `${line} [stale: ${staleCount} of ${facts.length}]`;
    })
    .join("\n");
}

/** The current facts of every file, oldest first, files by their last change. */
export function renderMap(files: readonly MapFile[]): string {
  const sections = byLastChange(files).flatMap((file) => {
    const currentFacts = currentFactsOldestFirst(file);
    if (currentFacts.length === 0) return [];
    return [[`### ${heading(file)}`, ...currentFacts.map(factLine)].join("\n")];
  });
  const body = sections.length === 0 ? NO_CURRENT_FACTS : sections.join("\n\n");
  return `${RENDERED_MAP_NOTE}\n\n${body}`;
}

/** The files whole: a heading per file, then every fact, a stale one marked with its reason. */
export function mapFacts(files: readonly MapFile[]): string {
  return files
    .map((file) => {
      const factLines = file.facts.map((fact) => (fact.stale ? `- [${fact.id}] [stale: ${staleReason(fact)}] ${fact.text}` : factLine(fact)));
      return [`### ${heading(file)}`, ...factLines].join("\n");
    })
    .join("\n\n");
}

/** The files `paths` whole; a path that is no map path or no map file is named as missing. */
export async function mapFactsOf(
  store: string,
  repositoryDir: string,
  paths: readonly string[],
  options: { root?: string; tip?: string } = {},
): Promise<string> {
  const validPaths = paths.map(mapPathOrNull).filter((path): path is string => path !== null);
  const files = await readMap(store, repositoryDir, { ...options, paths: validPaths });
  const found = new Set(files.map((file) => file.path));
  const missing = paths.filter((path) => !found.has(mapPathOrNull(path) ?? ""));
  const missingHeadings = missing.map((path) => `### ${path} (missing from the map)`);
  return [mapFacts(files), ...missingHeadings].filter((part) => part !== "").join("\n\n");
}

/** Every stale fact, in the order of `files` and of each file's facts. */
export function staleFacts(files: readonly MapFile[]): StaleFact[] {
  return files.flatMap(({ path, facts }) =>
    facts.filter((fact) => fact.stale).map((fact) => ({ path, id: fact.id, text: fact.text, reason: staleReason(fact) })),
  );
}

/** One markdown file per map file: `<path>.md` -> its heading and current facts, oldest first. */
export function mapSubjectFiles(files: readonly MapFile[]): Record<string, string> {
  const entries = files.map((file) => {
    const currentFacts = currentFactsOldestFirst(file);
    const body = currentFacts.length === 0 ? NO_CURRENT_FACTS : currentFacts.map(factLine).join("\n");
    return [`${file.path}.md`, `# ${heading(file)}\n\n${body}\n`] as const;
  });
  return Object.fromEntries(entries);
}
