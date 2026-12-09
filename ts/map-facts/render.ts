/**
 * The texts made from the map's files: listing, files whole, stale facts.
 * Consumes MapFile of read.ts; provides the render functions of the contract `map-facts`.
 */
import { mapPathOrNull } from "./fact.ts";
import { readMap, type MapFact, type MapFile } from "./read.ts";

export interface StaleFact { path: string; id: string; text: string; reason: string }

/** A sorted copy: `updated` ascending, ties by `path` ascending. */
export function byLastChange(files: readonly MapFile[]): MapFile[] {
  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...files].sort((a, b) => compare(a.updated, b.updated) || compare(a.path, b.path));
}

/** The words of a stale fact's mark. */
export function staleReason(fact: MapFact): string {
  if (fact.commit === null) return "no stamp";
  if (fact.files.length === 0) return "no files listed";
  if (fact.changed.length === 0) return "its commit is unknown here";
  return `changed ${fact.changed.join(", ")}`;
}

/** The fact's line, its stale mark when stale, and the line of its files when it lists any. */
function factEntry(fact: MapFact): string {
  const staleMark = fact.stale ? `[stale: ${staleReason(fact)}] ` : "";
  const factLine = `- [${fact.id}] ${staleMark}${fact.text}`;
  return fact.files.length === 0 ? factLine : `${factLine}\n  files: ${fact.files.join(", ")}`;
}

function heading(file: MapFile): string {
  return `${file.path} — ${file.description}`;
}

/** One line per file, oldest change first: path, description, fact count, and the stale mark when a fact of it is stale. */
export function mapListing(files: readonly MapFile[]): string {
  return byLastChange(files)
    .map(({ path, description, facts }) => {
      const staleCount = facts.filter((fact) => fact.stale).length;
      const line = `- ${path} — ${description} · ${facts.length} facts`;
      return staleCount === 0 ? line : `${line} [stale: ${staleCount} of ${facts.length}]`;
    })
    .join("\n");
}

/** The files whole: a heading per file, then every fact with its files, a stale one marked with its reason. */
export function mapFacts(files: readonly MapFile[]): string {
  return files
    .map((file) => [`### ${heading(file)}`, ...file.facts.map(factEntry)].join("\n"))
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

/** The stale facts of `files` in the form of mapFacts; a file without a stale fact is left out. "" when none is stale. */
export function staleFactsText(files: readonly MapFile[]): string {
  const staleOnlyFiles = files
    .map((file) => ({ ...file, facts: file.facts.filter((fact) => fact.stale) }))
    .filter((file) => file.facts.length > 0);
  return mapFacts(staleOnlyFiles);
}
