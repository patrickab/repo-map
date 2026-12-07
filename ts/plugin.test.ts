import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createMemoryStore, renderMemoryStore } from "memory-store";
import { repoStoreName } from "./git.ts";
import { mapWrite } from "./map-facts/write.ts";
import { DEFAULT_CHANGED_LINE_THRESHOLD, readModuleMap, writeDescriptions } from "./module-map/index.ts";
import {
  cleanUpTestWorld,
  commitAll,
  createRepository,
  useTemporaryStoreRoot,
  writeRepositoryFile,
} from "./module-map/test-support.ts";
import { repoMapPlugin, staleOfRepository } from "./plugin.ts";

const REPO_MAP_ROOT = resolve(import.meta.dir, "..");
const MEMORY_STORE_CLI = join(REPO_MAP_ROOT, "node_modules/.bin/memory-store");
const PLUGIN_PATH = join(import.meta.dir, "plugin.ts");
const CURRENT_FACT_PATH = "map/code/current";
const STALE_FACT_PATH = "map/code/stale";
const CURRENT_FACT_TEXT = "lib/util.ts holds the helpers (lib/util.ts:1)";
const STALE_FACT_TEXT = "file.ts exports one value (file.ts:1)";

const targetDirs: string[] = [];

afterEach(() => {
  for (const directory of targetDirs.splice(0)) rmSync(directory, { recursive: true, force: true });
  cleanUpTestWorld();
});

function createTargetDir(): string {
  const directory = mkdtempSync(join(tmpdir(), "repo-map-target-"));
  targetDirs.push(directory);
  return directory;
}

/** Run the memory-store CLI in `repository` with the repo-map plugin; answer stdout. */
function runCli(repository: string, ...args: string[]): string {
  const result = Bun.spawnSync([process.execPath, MEMORY_STORE_CLI, ...args, "--plugin", PLUGIN_PATH], {
    cwd: repository,
    env: process.env,
  });
  if (result.exitCode !== 0) throw new Error(`memory-store ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString();
}

interface MapWorld {
  repository: string;
  store: string;
  storeRoot: string;
  staleFactId: string;
}

/** A repository with a described folder, one current and one stale map fact in two map files. */
async function createMapWorld(): Promise<MapWorld> {
  const storeRoot = useTemporaryStoreRoot();
  const repository = createRepository();
  writeRepositoryFile(repository, "lib/util.ts", "export const util = 1;\n");
  writeRepositoryFile(repository, "lib/extra.ts", "export const extra = 1;\n");
  writeRepositoryFile(repository, "file.ts", "export const value = 1;\n");
  const firstCommit = commitAll(repository, "first");
  const store = await repoStoreName(repository);
  await writeDescriptions(repository, [{ path: "lib/", line: "Shared helpers" }, { path: "lib/util.ts", line: "Utilities" }], "test");
  const description = "a subject";
  await mapWrite({ store, commit: firstCommit, path: STALE_FACT_PATH, text: STALE_FACT_TEXT, description, root: storeRoot });
  writeRepositoryFile(repository, "file.ts", "export const value = 2;\n");
  const secondCommit = commitAll(repository, "second");
  await mapWrite({ store, commit: secondCommit, path: CURRENT_FACT_PATH, text: CURRENT_FACT_TEXT, description, root: storeRoot });
  const staleness = await staleOfRepository(repository);
  return { repository, store, storeRoot, staleFactId: staleness.mapFacts[0].id };
}

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("memory-store render with the repo-map plugin", () => {
  test("the CLI writes module-map.md and the map subject files without stale facts", async () => {
    const { repository, store } = await createMapWorld();
    const target = createTargetDir();

    runCli(repository, "render", store, target);

    expect(readFileSync(join(target, "module-map.md"), "utf8")).toBe(await readModuleMap(repository));
    expect(readFileSync(join(target, `${CURRENT_FACT_PATH}.md`), "utf8")).toContain(CURRENT_FACT_TEXT);
    expect(existsSync(join(target, `${STALE_FACT_PATH}.md`))).toBe(true);
    expect(readFileSync(join(target, `${STALE_FACT_PATH}.md`), "utf8")).not.toContain(STALE_FACT_TEXT);
  });

  test("a second render without change writes nothing", async () => {
    const { repository, store, storeRoot } = await createMapWorld();
    const target = createTargetDir();
    await renderMemoryStore(store, target, [repoMapPlugin(repository)], { root: storeRoot });

    const second = await renderMemoryStore(store, target, [repoMapPlugin(repository)], { root: storeRoot });

    expect(second.written).toEqual([]);
    expect([...second.unchanged].sort()).toEqual(["map/code/current.md", "map/code/stale.md", "module-map.md"]);
  });

  test("rendering another store with the repository's plugin rejects and writes nothing", async () => {
    const { repository, storeRoot } = await createMapWorld();
    await createMemoryStore("other-store", [], { root: storeRoot });
    const target = createTargetDir();

    const rendering = renderMemoryStore("other-store", target, [repoMapPlugin(repository)], { root: storeRoot });

    await expect(rendering).rejects.toThrow();
    expect(filesUnder(target)).toEqual([]);
  });
});

describe("staleness", () => {
  test("the CLI lists the gone, changed and missing module map entries and the stale map fact", async () => {
    useTemporaryStoreRoot();
    const repository = createRepository();
    for (const path of ["deleted.ts", "changed.ts", "untouched.ts"]) writeRepositoryFile(repository, path, "export {};\n");
    commitAll(repository, "first");
    const lines = ["deleted.ts", "changed.ts", "untouched.ts"].map((path) => ({ path, line: `About ${path}` }));
    await writeDescriptions(repository, lines, "test");
    rmSync(join(repository, "deleted.ts"));
    const manyLines = Array.from({ length: DEFAULT_CHANGED_LINE_THRESHOLD + 1 }, (_, index) => `// ${index}`);
    writeRepositoryFile(repository, "changed.ts", `${manyLines.join("\n")}\n`);
    writeRepositoryFile(repository, "new.ts", "export {};\n");
    commitAll(repository, "second");

    const output = runCli(repository, "stale", await repoStoreName(repository));

    const staleLines = output.split("\n").filter((line) => line.trim() !== "");
    const staleIds = staleLines.map((line) => JSON.parse(line).id).sort();
    expect(staleIds).toEqual(["changed.ts", "deleted.ts", "new.ts"]);
  });

  test("the CLI lists a path without description and the stale fact", async () => {
    const { repository, storeRoot, staleFactId } = await createMapWorld();

    const output = Bun.spawnSync([process.execPath, MEMORY_STORE_CLI, "--root", storeRoot, "stale", await repoStoreName(repository), "--plugin", PLUGIN_PATH], { cwd: repository }).stdout.toString();

    const staleIds = output.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line).id);
    expect(staleIds).toContain("lib/extra.ts");
    expect(staleIds).toContain(`${STALE_FACT_PATH}#${staleFactId}`);
  });

  test("staleOfRepository answers missing paths and the stale map fact", async () => {
    const { repository, staleFactId } = await createMapWorld();

    const staleness = await staleOfRepository(repository);

    const moduleMapPaths = staleness.moduleMap.map((entry) => `${entry.path}:${entry.reason}`);
    expect(moduleMapPaths).toContain("lib/extra.ts:missing");
    expect(staleness.moduleMap.some((entry) => entry.path === "lib/util.ts")).toBe(false);
    expect(staleness.mapFacts.map((fact) => [fact.path, fact.id])).toEqual([[STALE_FACT_PATH, staleFactId]]);
  });
});
