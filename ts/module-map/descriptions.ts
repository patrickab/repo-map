/**
 * Stored descriptions of module paths: one item per path in the memory-store log `module-map`.
 *
 * - Consumes memory-store's log primitive and plugin seam, the git helpers and readTree
 * - Provides descriptionRecord, descriptionLog, descriptionsOf and read/write/remove of descriptions
 */
import {
  createMemoryStore,
  type Item,
  type Log,
  line,
  MemoryStoreError,
  type Plugin,
  type PluginLog,
  pluginLogs,
  record,
} from "memory-store";
import { headCommit, repoStoreName } from "../git.ts";
import { readTree } from "./tree.ts";

export interface Description {
  path: string;
  line: string;
  commit: string;
}

export interface DescriptionLine {
  path: string;
  line: string;
}

export const descriptionRecord = record("description", {
  describe: "the one-line description of a module path",
  fields: {
    path: line({ required: true }),
    line: line({ required: true }),
    commit: line({ required: true }),
  },
});

export const descriptionLog: PluginLog = { record: descriptionRecord, path: "module-map", schemas: {} };

/** Opens only the log; the real plugin declaration renders the files. */
const descriptionPlugin: Plugin = {
  name: "repo-map-descriptions",
  logs: { descriptions: descriptionLog },
  render: () => ({}),
};

async function openDescriptionLog(repositoryDir: string): Promise<Log> {
  const storeName = await repoStoreName(repositoryDir);
  const logs = await pluginLogs(descriptionPlugin, storeName);
  return logs.descriptions!;
}

function descriptionOf(item: Item): Description {
  return { path: String(item.path), line: String(item.line), commit: String(item.commit) };
}

/** The latest live item of every path. */
function latestItemsByPath(items: readonly Item[]): Map<string, Item> {
  const latest = new Map<string, Item>();
  for (const item of items) {
    const path = String(item.path);
    const held = latest.get(path);
    if (!held || item.seq > held.seq) latest.set(path, item);
  }
  return latest;
}

/** The descriptions of live items by path; the highest seq wins for a path held by several items. */
export function descriptionsOf(items: readonly Item[]): Map<string, Description> {
  const descriptions = new Map<string, Description>();
  for (const [path, item] of latestItemsByPath(items)) descriptions.set(path, descriptionOf(item));
  return descriptions;
}

export async function readDescriptions(repositoryDir: string): Promise<Map<string, Description>> {
  try {
    const log = await openDescriptionLog(repositoryDir);
    return descriptionsOf(await log.state());
  } catch (error) {
    const isStoreMissing = error instanceof MemoryStoreError && error.code === "memory_store_missing";
    if (isStoreMissing) return new Map();
    throw error;
  }
}

function lineViolation(text: string): string | undefined {
  if (text.includes("\n")) return "holds a newline";
  if (text.trim() === "") return "is empty";
  return undefined;
}

async function checkLines(repositoryDir: string, lines: readonly DescriptionLine[]): Promise<void> {
  const treePaths = new Set((await readTree(repositoryDir)).paths);
  const violations: string[] = [];
  const seenPaths = new Set<string>();
  for (const { path, line: text } of lines) {
    if (seenPaths.has(path)) violations.push(`${path}: is given twice`);
    seenPaths.add(path);
    if (!treePaths.has(path)) violations.push(`${path}: is no module path of the tree`);
    const problem = lineViolation(text);
    if (problem) violations.push(`${path}: line ${problem}`);
  }
  if (violations.length > 0) throw new Error(`Invalid descriptions:\n${violations.join("\n")}`);
}

/** Store each line as its path's description at HEAD, replacing an existing one. */
export async function writeDescriptions(repositoryDir: string, lines: readonly DescriptionLine[], by: string): Promise<void> {
  await checkLines(repositoryDir, lines);
  await createMemoryStore(await repoStoreName(repositoryDir), []);
  const log = await openDescriptionLog(repositoryDir);
  const currentItems = latestItemsByPath(await log.state());
  const commit = await headCommit(repositoryDir);
  for (const { path, line: text } of lines) {
    const changes = { line: text.trim(), commit };
    const current = currentItems.get(path);
    if (current) await log.edit(current.id, changes, by, current.seq);
    else await log.add({ path, ...changes }, by);
  }
}

/** Remove every live item of each path; every path must have a description. */
export async function removeDescriptions(repositoryDir: string, paths: readonly string[], by: string): Promise<void> {
  const log = await openDescriptionLog(repositoryDir);
  const items = await log.state();
  const describedPaths = new Set(items.map((item) => String(item.path)));
  const undescribed = paths.filter((path) => !describedPaths.has(path));
  if (undescribed.length > 0) throw new Error(`No description of: ${undescribed.join(", ")}`);
  const removedPaths = new Set(paths);
  for (const item of items) {
    if (removedPaths.has(String(item.path))) await log.remove(item.id, by);
  }
}
