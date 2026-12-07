/**
 * Reads the repository map from memory-store and marks every fact stale or current against a tip commit.
 * Consumes the memory-store library and ts/git.ts; provides readMap of the contract `map-facts`.
 */
import { listMemories, MemoryStoreError, readMemory, type MemoryEntry } from "memory-store";
import { changedFilesSince, headCommit, isCommitKnown } from "../git.ts";
import { citedFiles, MAP_DIRECTORY, mapPath, stampCommit } from "./fact.ts";

export interface MapFact { id: string; text: string; commit: string | null; cites: string[]; changed: string[]; stale: boolean }
export interface MapFile { path: string; description: string; updated: string; facts: MapFact[] }
export interface MapReadOptions { root?: string; paths?: readonly string[]; tip?: string }

/** Listing errors that mean the store holds no map. */
const NO_MAP_CODES = new Set(["memory_store_missing", "undeclared_directory"]);

/**
 * The map's files with at least one active fact, every fact marked against `tip` (default HEAD of `repositoryDir`).
 * - Without `paths`: every file in the order of the listing walk (by area, then by file name)
 * - With `paths`: those files in their order, one that is no map file left out; an invalid path throws
 */
export async function readMap(store: string, repositoryDir: string, options: MapReadOptions = {}): Promise<MapFile[]> {
  const { root, paths, tip } = options;
  const wantedPaths = paths?.map(mapPath);
  const entries = await mapEntries(store, root);
  const head = tip ?? (await headCommit(repositoryDir));
  const markFact = factMarker(repositoryDir, head);
  const selected = wantedPaths ?? [...entries.keys()];
  const files = selected.flatMap((path) => {
    const entry = entries.get(path);
    return entry === undefined ? [] : [readFile(store, entry, root, markFact)];
  });
  return Promise.all(files);
}

/** The map's memories with an active fact, by path; empty when the store holds no map. */
async function mapEntries(store: string, root: string | undefined): Promise<Map<string, MemoryEntry>> {
  const entries = new Map<string, MemoryEntry>();
  let areas: string[];
  try {
    areas = (await listMemories(store, MAP_DIRECTORY, { root })).directories;
  } catch (error) {
    if (error instanceof MemoryStoreError && NO_MAP_CODES.has(error.code)) return entries;
    throw error;
  }
  for (const area of areas) {
    const { memories } = await listMemories(store, area, { root });
    for (const memory of memories) {
      if (memory.facts > 0) entries.set(memory.path, memory);
    }
  }
  return entries;
}

async function readFile(
  store: string,
  entry: MemoryEntry,
  root: string | undefined,
  markFact: (id: string, text: string) => Promise<MapFact>,
): Promise<MapFile> {
  const memory = await readMemory(store, entry.path, { root });
  const facts = await Promise.all(memory.facts.map((fact) => markFact(fact.id, fact.text)));
  return { path: entry.path, description: memory.description, updated: entry.updated ?? "", facts };
}

/** Marks facts against `head`, asking git at most once per distinct stamp commit. */
function factMarker(repositoryDir: string, head: string): (id: string, text: string) => Promise<MapFact> {
  const changedByCommit = new Map<string, Promise<Set<string> | null>>();
  const changedSince = (commit: string): Promise<Set<string> | null> => {
    let changed = changedByCommit.get(commit);
    if (changed === undefined) {
      changed = changedFilesOrNull(repositoryDir, commit, head);
      changedByCommit.set(commit, changed);
    }
    return changed;
  };
  return async (id, text) => {
    const commit = stampCommit(text);
    const cites = citedFiles(text);
    if (commit === null) return { id, text, commit, cites, changed: [], stale: true };
    if (commit === head) return { id, text, commit, cites, changed: [], stale: false };
    const changedFiles = await changedSince(commit);
    if (changedFiles === null) return { id, text, commit, cites, changed: [], stale: true };
    const changed = cites.filter((file) => changedFiles.has(file.replace(/^\.\//, "")));
    return { id, text, commit, cites, changed, stale: changed.length > 0 };
  };
}

/** The files changed between `commit` and `head`; null when the repository does not know `commit`. */
async function changedFilesOrNull(repositoryDir: string, commit: string, head: string): Promise<Set<string> | null> {
  if (!(await isCommitKnown(repositoryDir, commit))) return null;
  return changedFilesSince(repositoryDir, commit, head);
}
