import { describe, expect, test } from "bun:test";
import type { MapFact, MapFile } from "./read.ts";
import { byLastChange, mapFacts, mapFactsOf, mapListing, staleFacts, staleFactsText } from "./render.ts";
import { factText, seedMapFile, TEST_STORE, temporaryRoot, twoCommitRepository } from "./test-kit.ts";

function current(id: string, text: string): MapFact {
  return { id, text, commit: "abc", files: ["a.txt"], changed: [], stale: false };
}

function stale(id: string, text: string, commit: string | null = "abc", files: string[] = ["a.txt"], changed: string[] = []): MapFact {
  return { id, text, commit, files, changed, stale: true };
}

const fileA: MapFile = {
  path: "map/area/a",
  description: "A",
  updated: "2024-03-01T00:00:00Z",
  facts: [current("a3", "a new"), stale("a2", "a stale"), current("a1", "a old")],
};
const fileB: MapFile = { path: "map/area/b", description: "B", updated: "2024-01-01T00:00:00Z", facts: [stale("b1", "b stale")] };
const fileC: MapFile = { path: "map/area/c", description: "C", updated: "2024-02-01T00:00:00Z", facts: [current("c1", "c fact")] };

describe("mapListing and byLastChange", () => {
  test("lines by last change, oldest first, with stale counts", () => {
    const files = [fileA, fileB, fileC];
    expect(mapListing(files).split("\n")).toEqual([
      "- map/area/b — B · 1 facts [stale: 1 of 1]",
      "- map/area/c — C · 1 facts",
      "- map/area/a — A · 3 facts [stale: 1 of 3]",
    ]);
    expect(files.map((file) => file.path)).toEqual(["map/area/a", "map/area/b", "map/area/c"]);
    expect(mapListing([])).toBe("");
  });

  test("equal updated in path order", () => {
    const later = { ...fileC, path: "map/area/z", updated: fileA.updated };
    expect(byLastChange([later, fileA]).map((file) => file.path)).toEqual(["map/area/a", "map/area/z"]);
    expect(mapListing([later, fileA]).split("\n")[0]).toStartWith("- map/area/a ");
  });
});

describe("mapFacts, staleReason and staleFacts", () => {
  const file: MapFile = {
    path: "map/area/s",
    description: "S",
    updated: "",
    facts: [
      current("f1", "fine"),
      stale("f2", "unstamped", null, []),
      stale("f3", "old", "abc", []),
      stale("f4", "unknown"),
      stale("f5", "changed", "abc", ["a.txt", "src/b.ts", "c.md"], ["a.txt", "src/b.ts"]),
    ],
  };

  test("whole file with files and stale marks", () => {
    expect(mapFacts([file])).toBe(
      [
        "### map/area/s — S",
        "- [f1] fine",
        "  files: a.txt",
        "- [f2] [stale: no stamp] unstamped",
        "- [f3] [stale: no files listed] old",
        "- [f4] [stale: its commit is unknown here] unknown",
        "  files: a.txt",
        "- [f5] [stale: changed a.txt, src/b.ts] changed",
        "  files: a.txt, src/b.ts, c.md",
      ].join("\n"),
    );
  });

  test("stale facts with reasons", () => {
    expect(staleFacts([file])).toEqual([
      { path: "map/area/s", id: "f2", text: "unstamped", reason: "no stamp" },
      { path: "map/area/s", id: "f3", text: "old", reason: "no files listed" },
      { path: "map/area/s", id: "f4", text: "unknown", reason: "its commit is unknown here" },
      { path: "map/area/s", id: "f5", text: "changed", reason: "changed a.txt, src/b.ts" },
    ]);
  });

  test("staleFactsText: stale facts only, in mapFacts form, files without one left out", () => {
    expect(staleFactsText([fileA, fileC, file, fileB])).toBe(
      [
        "### map/area/a — A\n- [a2] [stale: its commit is unknown here] a stale\n  files: a.txt",
        [
          "### map/area/s — S",
          "- [f2] [stale: no stamp] unstamped",
          "- [f3] [stale: no files listed] old",
          "- [f4] [stale: its commit is unknown here] unknown",
          "  files: a.txt",
          "- [f5] [stale: changed a.txt, src/b.ts] changed",
          "  files: a.txt, src/b.ts, c.md",
        ].join("\n"),
        "### map/area/b — B\n- [b1] [stale: its commit is unknown here] b stale\n  files: a.txt",
      ].join("\n\n"),
    );
    expect(staleFactsText([fileC])).toBe("");
    expect(staleFactsText([])).toBe("");
  });
});

test("mapFactsOf marks stale facts and names missing paths", async () => {
  const { repository, firstCommit } = twoCommitRepository();
  const root = temporaryRoot();
  await seedMapFile(root, "map/waves/x", "X", [{ id: "x1", text: factText("about a", firstCommit, ["a.txt"]) }]);
  const result = await mapFactsOf(TEST_STORE, repository, ["map/waves/x", "map/waves/none", "not-a-map-path/a/b/c"], { root });
  expect(result).toBe(
    [
      "### map/waves/x — X\n- [x1] [stale: changed a.txt] about a\n  files: a.txt",
      "### map/waves/none (missing from the map)",
      "### not-a-map-path/a/b/c (missing from the map)",
    ].join("\n\n"),
  );
});
