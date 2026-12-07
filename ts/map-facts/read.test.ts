import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { createMemoryStore } from "memory-store";
import { readMap } from "./read.ts";
import { factText, seedMapFile, TEST_STORE, temporaryRoot, twoCommitRepository, UNKNOWN_SHA } from "./test-kit.ts";

describe("readMap staleness", () => {
  test("marks each fact against HEAD", async () => {
    const { repository, firstCommit, secondCommit } = twoCommitRepository();
    const root = temporaryRoot();
    const texts = [
      "no stamp a.txt:1",
      factText("first a.txt:1", firstCommit),
      factText("first b.txt:1", firstCommit),
      factText("unknown b.txt:1", UNKNOWN_SHA),
      factText("head a.txt:1", secondCommit),
    ];
    const updatedOf = (index: number) => `2024-01-0${9 - index}T00:00:00Z`;
    await seedMapFile(root, "map/a/one", "one", texts.map((text, index) => ({ id: `f${index}`, text, updated: updatedOf(index) })));

    const [file] = await readMap(TEST_STORE, repository, { root });
    const marks = file!.facts.map(({ id, text, commit, stale, changed }) => ({ id, text, commit, stale, changed }));
    expect(marks).toEqual([
      { id: "f0", text: texts[0]!, commit: null, stale: true, changed: [] },
      { id: "f1", text: texts[1]!, commit: firstCommit, stale: true, changed: ["a.txt"] },
      { id: "f2", text: texts[2]!, commit: firstCommit, stale: false, changed: [] },
      { id: "f3", text: texts[3]!, commit: UNKNOWN_SHA, stale: true, changed: [] },
      { id: "f4", text: texts[4]!, commit: secondCommit, stale: false, changed: [] },
    ]);
  });

  test("the option tip replaces HEAD", async () => {
    const { repository, firstCommit } = twoCommitRepository();
    const root = temporaryRoot();
    await seedMapFile(root, "map/a/one", "one", [{ id: "f0", text: factText("a.txt:1", firstCommit) }]);

    const [atTip] = await readMap(TEST_STORE, repository, { root, tip: firstCommit });
    const [atHead] = await readMap(TEST_STORE, repository, { root });
    expect(atTip!.facts[0]).toMatchObject({ stale: false, changed: [] });
    expect(atHead!.facts[0]).toMatchObject({ stale: true, changed: ["a.txt"] });
  });
});

test("a store without map answers an empty map and writes nothing", async () => {
  const { repository } = twoCommitRepository();
  const root = temporaryRoot();
  expect(await readMap(TEST_STORE, repository, { root })).toEqual([]);
  expect(readdirSync(root)).toEqual([]);

  await createMemoryStore(TEST_STORE, [], { root });
  const entriesBefore = readdirSync(root, { recursive: true });
  expect(await readMap(TEST_STORE, repository, { root })).toEqual([]);
  expect(readdirSync(root, { recursive: true })).toEqual(entriesBefore);
});

test("readMap file selection", async () => {
  const { repository, secondCommit } = twoCommitRepository();
  const root = temporaryRoot();
  const text = factText("a fact", secondCommit);
  await seedMapFile(root, "map/b/two", "two", [
    { id: "f0", text, updated: "2024-01-01T00:00:00Z" },
    { id: "f1", text, updated: "2024-03-01T00:00:00Z" },
  ]);
  await seedMapFile(root, "map/a/one", "one", [{ id: "f0", text }]);
  await seedMapFile(root, "map/a/gone", "gone", [{ id: "f0", text, retired: true }]);
  await seedMapFile(root, "map/a/deep/x", "deep", [{ id: "f0", text }]);

  const all = await readMap(TEST_STORE, repository, { root });
  expect(all.map((file) => file.path)).toEqual(["map/a/one", "map/b/two"]);
  expect(all[1]).toMatchObject({ description: "two", updated: "2024-03-01T00:00:00Z" });
  expect(all[1]!.facts.map((fact) => fact.id)).toEqual(["f1", "f0"]);

  const selected = await readMap(TEST_STORE, repository, { root, paths: ["b/two", "map/a/none", "map/a/one"] });
  expect(selected.map((file) => file.path)).toEqual(["map/b/two", "map/a/one"]);

  await expect(readMap(TEST_STORE, repository, { root, paths: ["map/a"] })).rejects.toThrow();
});
