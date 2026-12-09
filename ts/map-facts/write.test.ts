import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { MAX_FACT_CHARS } from "./fact.ts";
import { readMap } from "./read.ts";
import { factText, seedMapFile, storedFacts, temporaryRoot, TEST_STORE, twoCommitRepository, UNKNOWN_SHA } from "./test-kit.ts";
import { mapMove, mapRetire, mapWrite, type MapWrite } from "./write.ts";

/** Every map file with its stored fact texts (body, files line, stamp), newest first. */
const texts = async (root: string, repository: string) =>
  Promise.all(
    (await readMap(TEST_STORE, repository, { root })).map(async (file) => ({
      path: file.path,
      description: file.description,
      texts: (await storedFacts(root, file.path)).map((fact) => fact.text),
    })),
  );

describe("mapWrite", () => {
  test("adds and replaces facts, stamped with commit and files, read back with readMap", async () => {
    const root = temporaryRoot();
    const { repository, firstCommit, secondCommit } = twoCommitRepository();
    const base = { store: TEST_STORE, repositoryDir: repository, root };
    const first = await mapWrite({ ...base, path: "map/a/b", text: "first", files: ["a.txt"], description: "a b", commit: firstCommit });
    const second = await mapWrite({ ...base, path: "a/b", text: "second", files: ["b.txt", "b.txt"], commit: firstCommit });
    const [file] = await readMap(TEST_STORE, repository, { root });
    const firstId = file!.facts.find((fact) => fact.text.startsWith("first"))!.id;
    const replaced = await mapWrite({
      ...base,
      path: "map/a/b",
      id: firstId,
      text: "first again",
      files: ["a.txt", "b.txt"],
      commit: secondCommit,
      description: "a b renamed",
    });

    expect([first, second, replaced].map(({ op, path }) => ({ op, path }))).toEqual([
      { op: "add", path: "map/a/b" },
      { op: "add", path: "map/a/b" },
      { op: "update", path: "map/a/b" },
    ]);
    const storedIds = (await storedFacts(root, "map/a/b")).map((fact) => fact.id);
    expect(storedIds.sort()).toEqual([second.id, replaced.id].sort());
    const [result] = await texts(root, repository);
    expect(result!.path).toBe("map/a/b");
    expect(result!.description).toBe("a b renamed");
    expect([...result!.texts].sort()).toEqual([
      factText("first again", secondCommit, ["a.txt", "b.txt"]),
      factText("second", firstCommit, ["b.txt"]),
    ]);
  });

  const valid: Omit<MapWrite, "root" | "repositoryDir" | "commit"> = { store: TEST_STORE, path: "map/a/b", text: "fact", files: ["a.txt"], description: "a b" };
  const refusals: [string, Partial<MapWrite>][] = [
    ["two segments", { path: "map/a" }],
    ["five segments", { path: "a/b/c/d" }],
    ["dot-dot", { path: "../run/x" }],
    ["blank text", { text: "  \n " }],
    ["a text over the size cap", { text: "x".repeat(MAX_FACT_CHARS + 1) }],
    ["two paragraphs", { text: "one\n\ntwo" }],
    ["no files", { files: [] }],
    ["an untracked file", { files: ["a.txt", "missing.txt"] }],
    ["a folder", { files: ["map/"] }],
    ["commit not hex", { commit: "HEAD" }],
    ["unknown commit", { commit: UNKNOWN_SHA }],
    ["multi-line description", { description: "a\nb" }],
  ];
  test.each(refusals)("refuses %s before any store call", async (_name, change) => {
    const root = temporaryRoot();
    const { repository, secondCommit } = twoCommitRepository();
    await expect(mapWrite({ ...valid, repositoryDir: repository, commit: secondCommit, ...change, root })).rejects.toThrow();
    expect(readdirSync(root)).toEqual([]);
  });

  test("refuses a new file without description", async () => {
    const root = temporaryRoot();
    const { repository, secondCommit } = twoCommitRepository();
    await expect(mapWrite({ ...valid, repositoryDir: repository, commit: secondCommit, description: undefined, root })).rejects.toThrow();
    expect(await texts(root, repository)).toEqual([]);
  });

  test("refuses to replace a missing fact", async () => {
    const root = temporaryRoot();
    const { repository, secondCommit } = twoCommitRepository();
    await seedMapFile(root, "map/a/b", "b", [{ id: "f0", text: factText("one", secondCommit, ["a.txt"]) }]);
    const before = await storedFacts(root, "map/a/b");
    await expect(mapWrite({ ...valid, repositoryDir: repository, commit: secondCommit, id: "nope", root })).rejects.toThrow();
    expect(await storedFacts(root, "map/a/b")).toEqual(before);
  });

  test("concurrent adds keep both facts", async () => {
    const root = temporaryRoot();
    const { repository, secondCommit } = twoCommitRepository();
    const write = { ...valid, repositoryDir: repository, commit: secondCommit, root };
    await Promise.all([mapWrite({ ...write, text: "one" }), mapWrite({ ...write, text: "two" })]);
    expect(await storedFacts(root, "map/a/b")).toHaveLength(2);
  });

  test("an add makes the file the latest updated, its fact first", async () => {
    const root = temporaryRoot();
    const { repository, firstCommit, secondCommit } = twoCommitRepository();
    const older = factText("c", firstCommit, ["b.txt"]);
    await seedMapFile(root, "map/area/a", "a", [{ id: "f0", text: factText("a", firstCommit, ["b.txt"]), updated: "2024-03-01T00:00:00Z" }]);
    await seedMapFile(root, "map/area/c", "c", [{ id: "f1", text: older, updated: "2024-02-01T00:00:00Z" }]);
    await mapWrite({ store: TEST_STORE, repositoryDir: repository, root, path: "map/area/c", text: "new", files: ["a.txt"], commit: secondCommit });

    const files = await readMap(TEST_STORE, repository, { root });
    const fileA = files.find((file) => file.path === "map/area/a")!;
    const fileC = files.find((file) => file.path === "map/area/c")!;
    expect(fileC.updated > fileA.updated).toBe(true);
    expect((await storedFacts(root, "map/area/c")).map((fact) => fact.text)).toEqual([factText("new", secondCommit, ["a.txt"]), older]);
  });
});

describe("mapMove", () => {
  test("moves facts with texts and order kept", async () => {
    const root = temporaryRoot();
    const { repository } = twoCommitRepository();
    const one = factText("one", "abc1", ["a.txt"]);
    const two = factText("two", "abc1", ["b.txt"]);
    const three = factText("three", "abc1", ["a.txt"]);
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
    const { repository } = twoCommitRepository();
    const facts = ["one", "two", "three"].map((name, index) => ({ id: `f${index}`, text: factText(name, "c1", ["a.txt"]) }));
    await seedMapFile(root, "map/a/b", "b", facts);
    await seedMapFile(root, "map/a/c", "c", [{ id: "g0", text: factText("c", "c1", ["a.txt"]) }]);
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
