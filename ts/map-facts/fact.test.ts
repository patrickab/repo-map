import { describe, expect, test } from "bun:test";
import { checkFactSize, MAX_FACT_CHARS, mapPath, mapPathOrNull, normalizedFiles, parseStoredFact, storedFactText } from "./fact.ts";

describe("mapPath and mapPathOrNull", () => {
  test.each(["map/a/b", "a/b", " /map/a/b "])("%p normalises to map/a/b", (path) => {
    expect(mapPathOrNull(path)).toBe("map/a/b");
    expect(mapPath(path)).toBe("map/a/b");
  });

  test.each(["map/a", "a/b/c/d", "../run/x", "map/a/..", "map/a/b c"])("%p is invalid", (path) => {
    expect(mapPathOrNull(path)).toBeNull();
    expect(() => mapPath(path)).toThrow();
  });
});

describe("storedFactText and parseStoredFact", () => {
  test("the stored text is body, files line and stamp, and parses back", () => {
    const stored = storedFactText("a fact\nover two lines  \n", ["ts/a.ts", "x.md"], "0123abc");
    expect(stored).toBe("a fact\nover two lines\nfiles: ts/a.ts, x.md\n(explored at 0123abc)");
    expect(parseStoredFact(stored)).toEqual({ body: "a fact\nover two lines", files: ["ts/a.ts", "x.md"], commit: "0123abc" });
  });

  test.each([
    ["an old fact without files line", "cites a.ts:1\n(explored at 0123abc)", { body: "cites a.ts:1", files: [], commit: "0123abc" }],
    ["a text without stamp", "files: a.ts\nno stamp", { body: "files: a.ts\nno stamp", files: [], commit: null }],
    ["a stamp that is not last", "(explored at 0123abc)\nmore", { body: "(explored at 0123abc)\nmore", files: [], commit: null }],
  ])("%s", (_name, text, parsed) => {
    expect(parseStoredFact(text)).toEqual(parsed);
  });
});

test("normalizedFiles trims, drops ./ and duplicates, keeps the order", () => {
  expect(normalizedFiles([" b.ts ", "./a.ts", "b.ts", "a.ts"])).toEqual(["b.ts", "a.ts"]);
});

describe("checkFactSize", () => {
  test.each(["one line", `${"x".repeat(MAX_FACT_CHARS)}\n`, "two lines\nof one paragraph"])("accepts %#", (text) => {
    expect(() => checkFactSize(text)).not.toThrow();
  });

  test.each(["", " \n ", "x".repeat(MAX_FACT_CHARS + 1), "first paragraph\n\nsecond paragraph", "first\n  \nsecond"])(
    "refuses %#",
    (text) => {
      expect(() => checkFactSize(text)).toThrow("map_write:");
    },
  );
});
