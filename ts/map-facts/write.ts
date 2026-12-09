/**
 * Writes the repository map: adds, replaces, retires and moves facts of map files in memory-store.
 * Consumes the memory-store library, ts/git.ts and ts/map-facts/fact.ts; provides the write part of the contract `map-facts`.
 */
import { applyMemoryOps, createMemoryStore, MemoryStoreError, readMemory, type Memory, type MemoryOp } from "memory-store";
import { isCommitKnown, trackedFilesAt } from "../git.ts";
import { checkFactSize, MAP_DIRECTORY, mapPath, normalizedFiles, storedFactText } from "./fact.ts";

/**
 * A fact to add, or to put in place of the fact `id`.
 * - `files`: the repository files the fact is about, each in the tree of `commit`; a change to one marks the fact stale
 * - `text`: the body, one short paragraph; repo-map adds the files line and the stamp
 */
export interface MapWrite {
  store: string;
  repositoryDir: string;
  commit: string;
  path: string;
  text: string;
  files: readonly string[];
  description?: string;
  id?: string;
  root?: string;
}

const HEX_COMMIT = /^[0-9a-f]+$/;

/** Apply `ops` in one call; throws on the first failed op, else answers the id of each op's fact. */
async function applyOps(store: string, ops: MemoryOp[], root: string | undefined): Promise<(string | undefined)[]> {
  const results = await applyMemoryOps(store, ops, { root });
  return results.map((result) => {
    if (!result.ok) throw new Error(`${result.error}: ${result.message}`);
    return result.id;
  });
}

/** Apply the add or update `op`; answers the id of its fact. */
async function applyFactOp(store: string, op: MemoryOp, root: string | undefined): Promise<string> {
  const [id] = await applyOps(store, [op], root);
  if (id === undefined) throw new Error(`memory-store answered no fact id for the ${op.op} at ${op.path}`);
  return id;
}

/** The trimmed description, undefined when empty; throws for one with a line break. */
function subjectOf(description: string | undefined): string | undefined {
  const subject = description?.trim() || undefined;
  if (subject?.includes("\n") || subject?.includes("\r")) throw new Error("map_write: description must be one line");
  return subject;
}

/** Throws unless every one of `files` is a file in the tree of `commit`. */
async function checkFilesExist(repositoryDir: string, commit: string, files: readonly string[]): Promise<void> {
  if (!(await isCommitKnown(repositoryDir, commit))) {
    throw new Error(`map_write: commit ${commit} is unknown to the repository at ${repositoryDir}`);
  }
  const treeFiles = new Set(await trackedFilesAt(repositoryDir, commit));
  const missingFiles = files.filter((file) => !treeFiles.has(file));
  if (missingFiles.length > 0) {
    throw new Error(`map_write: no file in the tree of ${commit}: ${missingFiles.join(", ")}; give root-relative file paths`);
  }
}

/** Adds a fact to the file `path`, or replaces its fact `id`; stores the body with the files line and the stamp of `commit`. */
export async function mapWrite(write: MapWrite): Promise<{ op: "add" | "update"; path: string; id: string }> {
  const path = mapPath(write.path);
  checkFactSize(write.text);
  const files = normalizedFiles(write.files);
  if (files.length === 0) throw new Error("map_write: files must name at least one repository file the fact is about");
  if (!HEX_COMMIT.test(write.commit)) throw new Error(`map_write: commit ${JSON.stringify(write.commit)} must be a hex sha`);
  const description = subjectOf(write.description);
  await checkFilesExist(write.repositoryDir, write.commit, files);
  const text = storedFactText(write.text, files, write.commit);
  const describe = description === undefined ? {} : { description };

  await createMemoryStore(write.store, [MAP_DIRECTORY], { root: write.root });
  if (write.id === undefined) {
    const id = await applyFactOp(write.store, { op: "add", path, text, ...describe }, write.root);
    return { op: "add", path, id };
  }
  const id = await applyFactOp(write.store, { op: "update", path, id: write.id, text, ...describe }, write.root);
  return { op: "update", path, id };
}

/** The memory at `path`; a missing memory or store counts as one without facts. */
async function memoryOrEmpty(store: string, path: string, root: string | undefined): Promise<Memory> {
  try {
    return await readMemory(store, path, { root });
  } catch (error) {
    const isMissing = error instanceof MemoryStoreError && ["not_found", "memory_store_missing"].includes(error.code);
    if (isMissing) return { description: "", facts: [] };
    throw error;
  }
}

/** The memory at `path`; throws when it holds no active fact. */
async function memoryToChange(store: string, path: string, root: string | undefined): Promise<Memory> {
  const memory = await memoryOrEmpty(store, path, root);
  if (memory.facts.length === 0) throw new Error(`${path} holds no fact in the map of ${store}`);
  return memory;
}

/** Retires the fact `id` of `path`; without `id` every fact of it. */
export async function mapRetire(
  store: string,
  path: string,
  id?: string,
  options: { root?: string } = {},
): Promise<{ path: string; retired: number }> {
  const memoryPath = mapPath(path);
  const { facts } = await memoryToChange(store, memoryPath, options.root);
  const ids = id === undefined ? facts.map((fact) => fact.id) : [id];
  if (id !== undefined && !facts.some((fact) => fact.id === id)) {
    throw new Error(`${memoryPath} holds no active fact ${id} in the map of ${store}`);
  }
  const retires: MemoryOp[] = ids.map((factId) => ({ op: "retire", path: memoryPath, id: factId }));
  await applyOps(store, retires, options.root);
  return { path: memoryPath, retired: ids.length };
}

/** Moves every fact of `from` into `into`, texts and order kept; `into` gets the subject of `from` when it holds no fact. */
export async function mapMove(
  store: string,
  from: string,
  into: string,
  options: { root?: string } = {},
): Promise<{ from: string; into: string; moved: number }> {
  const source = mapPath(from);
  const target = mapPath(into);
  if (source === target) {
    throw new Error(`Cannot move ${source} into itself`);
  }
  const { root } = options;
  const sourceMemory = await memoryToChange(store, source, root);
  const targetMemory = await memoryOrEmpty(store, target, root);
  const describe = targetMemory.facts.length === 0 ? { description: sourceMemory.description } : {};
  const oldestFirst = [...sourceMemory.facts].reverse();

  const adds: MemoryOp[] = oldestFirst.map((fact, index) => ({
    op: "add",
    path: target,
    text: fact.text,
    ...(index === 0 ? describe : {}),
  }));
  await applyOps(store, adds, root);
  const retires: MemoryOp[] = oldestFirst.map((fact) => ({ op: "retire", path: source, id: fact.id }));
  await applyOps(store, retires, root);
  return { from: source, into: target, moved: oldestFirst.length };
}
