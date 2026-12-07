import { describe, expect, test } from "bun:test";
import { citedFiles, mapPath, mapPathOrNull, stampCommit, stampedText } from "./fact.ts";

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

describe("stampedText and stampCommit", () => {
  test("a stamped text carries the commit on its last line", () => {
    const stamped = stampedText("a fact  \n", "0123abc");
    expect(stamped).toBe("a fact\n(explored at 0123abc)");
    expect(stampCommit(stamped)).toBe("0123abc");
  });

  test.each(["(explored at 0123abc)\nmore text", "no stamp"])("%p has no stamp", (text) => {
    expect(stampCommit(text)).toBeNull();
  });
});

test.each([
  ["a.txt:1", ["a.txt"]],
  ["src/x.ts:10-20 and src/x.ts:30", ["src/x.ts"]],
  ["Makefile:3 docker/Dockerfile:1", ["Makefile", "docker/Dockerfile"]],
  ["./a.txt:2", ["./a.txt"]],
  ["see b.md:4, then a.txt:1", ["b.md", "a.txt"]],
  ["no cite here", []],
  ["a.txt without line", []],
])("citedFiles of %p", (text, cites) => {
  expect(citedFiles(text)).toEqual(cites);
});
