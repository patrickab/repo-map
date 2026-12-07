/**
 * Writes the repository map: adds, replaces, retires and moves facts of map files in memory-store.
 * Consumes the memory-store library and ts/map-facts/fact.ts; provides the write part of the contract `map-facts`.
 */
import { applyMemoryOps, createMemoryStore, MemoryStoreError, readMemory, type Memory, type MemoryOp } from "memory-store";
import { citedFiles, MAP_DIRECTORY, mapPath, stampedText } from "./fact.ts";

export interface MapWrite { store: string; commit: string; path: string; text: string; description?: string; id?: string; root?: string }

const HEX_COMMIT = /^[0-9a-f]+$/;

/** Apply `ops` in one call; throws on the first failed op. */
async function applyOps(store: string, ops: MemoryOp[], root: string | undefined): Promise<void> {
  const results = await applyMemoryOps(store, ops, { root });
  for (const result of results) {
    if (!result.ok) throw new Error(`${result.error}: ${result.message}`);
  }
}

/** The trimmed description, undefined when empty; throws for one with a line break. */
function subjectOf(description: string | undefined): string | undefined {
  const subject = description?.trim() || undefined;
  if (subject?.includes("\n") || subject?.includes("\r")) throw new Error("map_write: description must be one line");
  return subject;
}

/** Adds a fact to the file `path`, or replaces its fact `id`; the text is stamped with `commit`. */
export async function mapWrite(write: MapWrite): Promise<{ op: "add" | "update"; path: string }> {
  const path = mapPath(write.path);
  if (write.text.trim() === "") throw new Error("map_write: text must not be empty");
  if (citedFiles(write.text).length === 0) throw new Error("map_write: text must cite at least one file:line");
  if (!HEX_COMMIT.test(write.commit)) throw new Error(`map_write: commit ${JSON.stringify(write.commit)} must be a hex sha`);
  const description = subjectOf(write.description);
  const text = stampedText(write.text, write.commit);
  const describe = description === undefined ? {} : { description };

  await createMemoryStore(write.store, [MAP_DIRECTORY], { root: write.root });
  if (write.id === undefined) {
    await applyOps(write.store, [{ op: "add", path, text, ...describe }], write.root);
    return { op: "add", path };
  }
  await applyOps(write.store, [{ op: "update", path, id: write.id, text, ...describe }], write.root);
  return { op: "update", path };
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
