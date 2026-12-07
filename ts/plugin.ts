/**
 * The memory-store plugin of repo-map: renders module-map.md and the map subject files, reports stale descriptions.
 *
 * - Consumes ts/module-map/, readMap, staleFacts and mapSubjectFiles of ts/map-facts/, repoStoreName of ts/git.ts
 * - Provides repoMapPlugin, staleOfRepository and the default plugin for the CLI's working directory
 */
import type { Item, Plugin } from "memory-store";
import { repoStoreName } from "./git.ts";
import { readMap } from "./map-facts/read.ts";
import { mapSubjectFiles, type StaleFact, staleFacts } from "./map-facts/render.ts";
import {
  descriptionLog,
  descriptionsOf,
  readTree,
  renderModuleMap,
  type StaleEntry,
  staleEntries,
  type StalenessOptions,
} from "./module-map/index.ts";

export interface RepoMapStaleness {
  moduleMap: StaleEntry[];
  mapFacts: StaleFact[];
}

/** The whole staleness of a repository: module map entries and stale map facts. */
export async function staleOfRepository(repositoryDir: string, options: StalenessOptions = {}): Promise<RepoMapStaleness> {
  const store = await repoStoreName(repositoryDir);
  const moduleMap = await staleEntries(repositoryDir, options);
  const mapFacts = staleFacts(await readMap(store, repositoryDir));
  return { moduleMap, mapFacts };
}

/** The plugin of the repository `repositoryDir` belongs to; one staleness snapshot per plugin object. */
export function repoMapPlugin(repositoryDir: string): Plugin {
  let stalePaths: Promise<Set<string>> | undefined;

  async function render(logs: Record<string, { items: Item[] }>, store: { memoryStore: string; root: string }) {
    const repositoryStore = await repoStoreName(repositoryDir);
    if (store.memoryStore !== repositoryStore) {
      throw new Error(`Store ${store.memoryStore} is not the store ${repositoryStore} of repository ${repositoryDir}`);
    }
    const tree = await readTree(repositoryDir);
    const moduleMap = renderModuleMap(tree.paths, descriptionsOf(logs.descriptions.items));
    const mapFiles = await readMap(store.memoryStore, repositoryDir, { root: store.root });
    return { "module-map.md": moduleMap, ...mapSubjectFiles(mapFiles) };
  }

  async function isStale(item: Item): Promise<boolean> {
    stalePaths ??= staleEntries(repositoryDir).then((entries) => new Set(entries.map((entry) => entry.path)));
    if (typeof item.path !== "string") return false;
    return (await stalePaths).has(item.path);
  }

  return { name: "repo-map", logs: { descriptions: descriptionLog }, render, isStale };
}

export default repoMapPlugin(process.cwd());
