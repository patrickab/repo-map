import { afterEach, describe, expect, test } from "bun:test";
import { pluginLogs, type Plugin } from "memory-store";
import { repoStoreName } from "../git.ts";
import { descriptionLog, writeDescriptions } from "./descriptions.ts";
import { staleEntries } from "./staleness.ts";
import { cleanUpTestWorld, commitAll, createRepository, git, useTemporaryStoreRoot, writeRepositoryFile } from "./test-support.ts";

const WRITER = "staleness-test";
const UNKNOWN_COMMIT = "0123456789abcdef0123456789abcdef01234567";

afterEach(cleanUpTestWorld);

function createCommittedRepository(files: Record<string, string>): string {
  useTemporaryStoreRoot();
  const root = createRepository();
  for (const [path, content] of Object.entries(files)) writeRepositoryFile(root, path, content);
  commitAll(root, "initial");
  return root;
}

async function describePaths(root: string, paths: string[]): Promise<void> {
  await writeDescriptions(root, paths.map((path) => ({ path, line: `about ${path}` })), WRITER);
}

const numberedLines = (count: number): string =>
  Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n") + "\n";

describe("staleEntries", () => {
  test("lists every undescribed path as missing, then nothing once all are described", async () => {
    const root = createCommittedRepository({ "a.ts": "a\n", "src/b.ts": "b\n" });

    expect(await staleEntries(root)).toEqual([
      { path: "a.ts", reason: "missing" },
      { path: "src/", reason: "missing" },
      { path: "src/b.ts", reason: "missing" },
    ]);

    await describePaths(root, ["a.ts", "src/", "src/b.ts"]);
    expect(await staleEntries(root)).toEqual([]);
  });

  test("answers gone for described paths that left the tree", async () => {
    const root = createCommittedRepository({ "a.ts": "a\n", "src/b.ts": "b\n" });
    await describePaths(root, ["a.ts", "src/", "src/b.ts"]);
    git(root, "rm", "-q", "src/b.ts");
    commitAll(root, "delete b");

    expect(await staleEntries(root)).toEqual([
      { path: "src/", reason: "gone" },
      { path: "src/b.ts", reason: "gone" },
    ]);
  });

  test("answers changed for a file only above the changed-line threshold", async () => {
    const root = createCommittedRepository({ "a.ts": numberedLines(10) });
    await describePaths(root, ["a.ts"]);
    const edited = numberedLines(10).replace("line 3\n", "edited 3\n").replace("line 7\n", "edited 7\n");
    writeRepositoryFile(root, "a.ts", edited);
    commitAll(root, "edit two lines");

    expect(await staleEntries(root, { changedLineThreshold: 3 })).toEqual([{ path: "a.ts", reason: "changed" }]);
    expect(await staleEntries(root, { changedLineThreshold: 4 })).toEqual([]);
    expect(await staleEntries(root)).toEqual([]);
  });

  test("answers changed for a folder only when its direct children change", async () => {
    const root = createCommittedRepository({ "src/b.ts": "b\n", "src/sub/c.ts": "c\n" });
    await describePaths(root, ["src/", "src/b.ts", "src/sub/", "src/sub/c.ts"]);
    writeRepositoryFile(root, "src/b.ts", "b changed\n");
    writeRepositoryFile(root, "src/sub/d.ts", "d\n");
    commitAll(root, "edit b, add d");

    expect(await staleEntries(root)).toEqual([
      { path: "src/sub/", reason: "changed" },
      { path: "src/sub/d.ts", reason: "missing" },
    ]);

    writeRepositoryFile(root, "src/other/e.ts", "e\n");
    commitAll(root, "add other");
    expect(await staleEntries(root)).toEqual([
      { path: "src/", reason: "changed" },
      { path: "src/other/", reason: "missing" },
      { path: "src/other/e.ts", reason: "missing" },
      { path: "src/sub/", reason: "changed" },
      { path: "src/sub/d.ts", reason: "missing" },
    ]);
  });

  test("never reports excluded paths, and excluded files leave their folder unchanged", async () => {
    const root = createCommittedRepository({ "docs/a.md": "a\n", "src/b.ts": "b\n" });
    await describePaths(root, ["docs/", "docs/a.md", "src/", "src/b.ts"]);
    writeRepositoryFile(root, ".repomapignore", "docs/\n*.gen.ts\n");
    writeRepositoryFile(root, "src/x.gen.ts", "x\n");
    commitAll(root, "ignore docs and generated files");

    expect(await staleEntries(root)).toEqual([{ path: ".repomapignore", reason: "missing" }]);
  });

  test("answers changed for descriptions whose commit the repository does not know", async () => {
    const root = createCommittedRepository({ "a.ts": "a\n", "src/b.ts": "b\n" });
    await describePaths(root, ["src/b.ts"]);
    const plugin: Plugin = { name: "staleness-test", logs: { descriptions: descriptionLog }, render: () => ({}) };
    const logs = await pluginLogs(plugin, await repoStoreName(root));
    for (const path of ["a.ts", "src/"]) {
      await logs.descriptions!.add({ path, line: `about ${path}`, commit: UNKNOWN_COMMIT }, WRITER);
    }

    expect(await staleEntries(root)).toEqual([
      { path: "a.ts", reason: "changed" },
      { path: "src/", reason: "changed" },
    ]);
  });
});
