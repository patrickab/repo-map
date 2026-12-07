import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { type Item, pluginLogs } from "memory-store";
import {
  descriptionLog,
  descriptionsOf,
  readDescriptions,
  removeDescriptions,
  writeDescriptions,
} from "./descriptions.ts";
import { cleanUpTestWorld, commitAll, createRepository, git, useTemporaryStoreRoot, writeRepositoryFile } from "./test-support.ts";

afterEach(cleanUpTestWorld);

function handBuiltItem(seq: number, path: string, line: string): Item {
  return { id: `description-${seq}`, seq, at: "2024-01-01T00:00:00Z", by: "tester", path, line, commit: `commit-${seq}` };
}

/** A repository with committed a.ts and src/b.ts, and a fresh store root. */
function createDescribedRepository(): string {
  useTemporaryStoreRoot();
  const root = createRepository();
  writeRepositoryFile(root, "a.ts", "a");
  writeRepositoryFile(root, "src/b.ts", "b");
  commitAll(root, "first");
  return root;
}

test("descriptionsOf keeps the highest seq of a path", () => {
  const items = [handBuiltItem(5, "a.ts", "newer"), handBuiltItem(2, "a.ts", "older"), handBuiltItem(3, "src/", "Sources")];

  const descriptions = descriptionsOf(items);

  expect([...descriptions.keys()].sort()).toEqual(["a.ts", "src/"]);
  expect(descriptions.get("a.ts")).toEqual({ path: "a.ts", line: "newer", commit: "commit-5" });
});

test("a write from a subfolder creates the store and stores trimmed lines at HEAD", async () => {
  const root = createDescribedRepository();
  const storeRoot = process.env.MEMORY_STORE_ROOT!;
  const head = git(root, "rev-parse", "HEAD");
  const storeDir = join(storeRoot, basename(root));

  expect((await readDescriptions(root)).size).toBe(0);
  expect(existsSync(storeDir)).toBe(false);

  const lines = [
    { path: "a.ts", line: "  First line  " },
    { path: "src/", line: "Sources" },
  ];
  await writeDescriptions(join(root, "src"), lines, "tester");

  expect(existsSync(storeDir)).toBe(true);
  const descriptions = await readDescriptions(root);
  expect(descriptions).toEqual(
    new Map([
      ["a.ts", { path: "a.ts", line: "First line", commit: head }],
      ["src/", { path: "src/", line: "Sources", commit: head }],
    ]),
  );
});

test("a second write replaces line and commit in the same item", async () => {
  const root = createDescribedRepository();
  await writeDescriptions(root, [{ path: "a.ts", line: "First line" }], "tester");
  writeRepositoryFile(root, "a.ts", "changed");
  const secondCommit = commitAll(root, "second");

  await writeDescriptions(root, [{ path: "a.ts", line: "Second line" }], "tester");

  const descriptions = await readDescriptions(root);
  expect(descriptions.get("a.ts")).toEqual({ path: "a.ts", line: "Second line", commit: secondCommit });
  const plugin = { name: "test", logs: { descriptions: descriptionLog }, render: () => ({}) };
  const logs = await pluginLogs(plugin, basename(root));
  const items = await logs.descriptions!.state();
  expect(items.filter((item) => item.path === "a.ts")).toHaveLength(1);
});

test("an invalid line rejects the whole write", async () => {
  const root = createDescribedRepository();
  writeRepositoryFile(root, "docs/c.md", "c");
  writeRepositoryFile(root, ".repomapignore", "docs/\n");
  commitAll(root, "docs");
  await writeDescriptions(root, [{ path: "a.ts", line: "A" }], "tester");
  const invalidLines = [
    { path: "nope.ts", line: "Untracked" },
    { path: "src", line: "No trailing slash" },
    { path: "docs/c.md", line: "Excluded" },
    { path: "a.ts", line: "   " },
    { path: "a.ts", line: "two\nlines" },
  ];

  for (const invalidLine of invalidLines) {
    const lines = [{ path: "src/b.ts", line: "Valid" }, invalidLine];
    await expect(writeDescriptions(root, lines, "tester")).rejects.toThrow();
  }

  expect([...(await readDescriptions(root)).keys()]).toEqual(["a.ts"]);
});

test("remove drops a description and rejects a path without one", async () => {
  const root = createDescribedRepository();
  const lines = [
    { path: "a.ts", line: "A" },
    { path: "src/", line: "Sources" },
  ];
  await writeDescriptions(root, lines, "tester");

  await removeDescriptions(root, ["a.ts"], "tester");
  expect([...(await readDescriptions(root)).keys()]).toEqual(["src/"]);

  await expect(removeDescriptions(root, ["src/", "a.ts"], "tester")).rejects.toThrow("a.ts");
  expect([...(await readDescriptions(root)).keys()]).toEqual(["src/"]);
});
