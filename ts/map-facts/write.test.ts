import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { readMap } from "./read.ts";
import { createRepository, factText, seedMapFile, storedFacts, temporaryRoot, TEST_STORE, UNKNOWN_SHA } from "./test-kit.ts";
import { mapMove, mapRetire, mapWrite, type MapWrite } from "./write.ts";

const texts = async (root: string, repository: string) =>
  (await readMap(TEST_STORE, repository, { root, tip: UNKNOWN_SHA })).map((file) => ({
    path: file.path,
    description: file.description,
    texts: file.facts.map((fact) => fact.text),
  }));

describe("mapWrite", () => {
  test("adds and replaces facts, stamped, read back with readMap", async () => {
    const root = temporaryRoot();
    const repository = createRepository();
    const base = { store: TEST_STORE, root };
    const first = await mapWrite({ ...base, path: "map/a/b", text: "first at a.txt:1", description: "a b", commit: "c1" });
    const second = await mapWrite({ ...base, path: "a/b", text: "second at a.txt:2", commit: "c1" });
    const [file] = await readMap(TEST_STORE, repository, { root, tip: "c1" });
    const firstId = file!.facts.find((fact) => fact.text.startsWith("first"))!.id;
    const replaced = await mapWrite({ ...base, path: "map/a/b", id: firstId, text: "first again at a.txt:1", commit: "c2", description: "a b renamed" });

    expect([first, second, replaced]).toEqual([
      { op: "add", path: "map/a/b" },
      { op: "add", path: "map/a/b" },
      { op: "update", path: "map/a/b" },
    ]);
    const [result] = await texts(root, repository);
    expect(result!.path).toBe("map/a/b");
    expect(result!.description).toBe("a b renamed");
    expect([...result!.texts].sort()).toEqual(["first again at a.txt:1\n(explored at c2)", "second at a.txt:2\n(explored at c1)"]);
  });

  const valid: Omit<MapWrite, "root"> = { store: TEST_STORE, path: "map/a/b", text: "fact at a.txt:1", commit: "c1", description: "a b" };
  const refusals: [string, Partial<MapWrite>][] = [
    ["two segments", { path: "map/a" }],
    ["five segments", { path: "a/b/c/d" }],
    ["dot-dot", { path: "../run/x" }],
    ["blank text", { text: "  \n " }],
    ["no cite", { text: "no cite here" }],
    ["commit not hex", { commit: "HEAD" }],
    ["multi-line description", { description: "a\nb" }],
  ];
  test.each(refusals)("refuses %s before any store call", async (_name, change) => {
    const root = temporaryRoot();
    await expect(mapWrite({ ...valid, ...change, root })).rejects.toThrow();
    expect(await texts(root, createRepository())).toEqual([]);
    expect(readdirSync(root)).toEqual([]);
  });

  test("refuses a new file without description", async () => {
    const root = temporaryRoot();
    await expect(mapWrite({ ...valid, description: undefined, root })).rejects.toThrow();
    expect(await texts(root, createRepository())).toEqual([]);
  });

  test("refuses to replace a missing fact", async () => {
    const root = temporaryRoot();
    await seedMapFile(root, "map/a/b", "b", [{ id: "f0", text: factText("one at a.txt:1", "c1") }]);
    const before = await storedFacts(root, "map/a/b");
    await expect(mapWrite({ ...valid, id: "nope", root })).rejects.toThrow();
    expect(await storedFacts(root, "map/a/b")).toEqual(before);
  });

  test("concurrent adds keep both facts", async () => {
    const root = temporaryRoot();
    await Promise.all([
      mapWrite({ ...valid, root, text: "one at a.txt:1" }),
      mapWrite({ ...valid, root, text: "two at a.txt:2" }),
    ]);
    expect(await storedFacts(root, "map/a/b")).toHaveLength(2);
  });

  test("an add makes the file the latest updated, its fact first", async () => {
    const root = temporaryRoot();
    await seedMapFile(root, "map/area/a", "a", [{ id: "f0", text: factText("a at a.txt:1", "c1"), updated: "2024-03-01T00:00:00Z" }]);
    await seedMapFile(root, "map/area/c", "c", [{ id: "f1", text: factText("c at a.txt:1", "c1"), updated: "2024-02-01T00:00:00Z" }]);
    await mapWrite({ store: TEST_STORE, root, path: "map/area/c", text: "new at a.txt:2", commit: "c2" });

    const files = await readMap(TEST_STORE, createRepository(), { root, tip: "c2" });
    const fileA = files.find((file) => file.path === "map/area/a")!;
    const fileC = files.find((file) => file.path === "map/area/c")!;
    expect(fileC.updated > fileA.updated).toBe(true);
    expect(fileC.facts.map((fact) => fact.text)).toEqual(["new at a.txt:2\n(explored at c2)", factText("c at a.txt:1", "c1")]);
  });
});

describe("mapMove", () => {
  test("moves facts with texts and order kept", async () => {
    const root = temporaryRoot();
    const repository = createRepository();
    const one = factText("one at a.txt:1", "abc1");
    const two = factText("two at b.txt:1", "abc1");
    const three = factText("three at c.txt:1", "abc1");
    await seedMapFile(root, "map/a/b", "b", [
      { id: "f0", text: one, updated: "2024-01-01T00:00:00Z" },
      { id: "f1", text: two, updated: "2024-01-02T00:00:00Z" },
    ]);
    await seedMapFile(root, "map/a/c", "c", [{ id: "f2", text: three }]);

    expect(await mapMove(TEST_STORE, "map/a/b", "map/a/c", { root })).toEqual({ from: "map/a/b", into: "map/a/c", moved: 2 });
    const afterFirst = await texts(root, repository);
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0]!.path).toBe("map/a/c");
    expect(afterFirst[0]!.description).toBe("c");
    const factsOfC = afterFirst[0]!.texts;
    expect([...factsOfC].sort()).toEqual([one, three, two]);
    expect(factsOfC.indexOf(two)).toBeLessThan(factsOfC.indexOf(one));

    await mapMove(TEST_STORE, "map/a/c", "map/a/d", { root });
    expect(await texts(root, repository)).toEqual([{ path: "map/a/d", description: "c", texts: factsOfC }]);

    await expect(mapMove(TEST_STORE, "map/a/b", "map/a/d", { root })).rejects.toThrow();
  });
});

describe("mapRetire", () => {
  test("retires one fact, then every fact", async () => {
    const root = temporaryRoot();
    const repository = createRepository();
    const facts = ["one", "two", "three"].map((name, index) => ({ id: `f${index}`, text: factText(`${name} at a.txt:1`, "c1") }));
    await seedMapFile(root, "map/a/b", "b", facts);
    await seedMapFile(root, "map/a/c", "c", [{ id: "g0", text: factText("c at a.txt:1", "c1") }]);
    const fileC = await storedFacts(root, "map/a/c");

    expect(await mapRetire(TEST_STORE, "map/a/b", "f1", { root })).toEqual({ path: "map/a/b", retired: 1 });
    const remaining = await storedFacts(root, "map/a/b");
    expect(remaining.map((fact) => fact.id).sort()).toEqual(["f0", "f2"]);

    await expect(mapRetire(TEST_STORE, "map/a/b", "nope", { root })).rejects.toThrow();
    expect(await storedFacts(root, "map/a/b")).toEqual(remaining);

    expect(await mapRetire(TEST_STORE, "a/b", undefined, { root })).toEqual({ path: "map/a/b", retired: 2 });
    expect((await texts(root, repository)).map((file) => file.path)).toEqual(["map/a/c"]);
    expect(await storedFacts(root, "map/a/c")).toEqual(fileC);

    await expect(mapRetire(TEST_STORE, "map/a/b", undefined, { root })).rejects.toThrow();
    await expect(mapRetire("no-such-store", "map/a/b", undefined, { root })).rejects.toThrow();
  });
});
