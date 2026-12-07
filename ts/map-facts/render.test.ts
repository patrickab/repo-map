import { describe, expect, test } from "bun:test";
import type { MapFact, MapFile } from "./read.ts";
import { byLastChange, mapFacts, mapFactsOf, mapListing, mapSubjectFiles, RENDERED_MAP_NOTE, renderMap, staleFacts } from "./render.ts";
import { factText, seedMapFile, TEST_STORE, temporaryRoot, twoCommitRepository } from "./test-kit.ts";

function current(id: string, text: string): MapFact {
  return { id, text, commit: "abc", cites: [], changed: [], stale: false };
}

function stale(id: string, text: string, commit: string | null = "abc", changed: string[] = []): MapFact {
  return { id, text, commit, cites: changed, changed, stale: true };
}

const fileA: MapFile = {
  path: "map/area/a",
  description: "A",
  updated: "2024-03-01T00:00:00Z",
  facts: [current("a3", "a new"), stale("a2", "a stale"), current("a1", "a old")],
};
const fileB: MapFile = { path: "map/area/b", description: "B", updated: "2024-01-01T00:00:00Z", facts: [stale("b1", "b stale")] };
const fileC: MapFile = { path: "map/area/c", description: "C", updated: "2024-02-01T00:00:00Z", facts: [current("c1", "c fact")] };

describe("renderMap", () => {
  test("current facts oldest first, files by last change", () => {
    const expected = [RENDERED_MAP_NOTE, "### map/area/c — C\n- [c1] c fact", "### map/area/a — A\n- [a1] a old\n- [a3] a new"].join("\n\n");
    expect(renderMap([fileA, fileB, fileC])).toBe(expected);
  });

  test("no current facts", () => {
    expect(renderMap([])).toBe(`${RENDERED_MAP_NOTE}\n\n(no current facts)`);
    expect(renderMap([fileB])).toBe(`${RENDERED_MAP_NOTE}\n\n(no current facts)`);
  });
});

describe("mapListing and byLastChange", () => {
  test("lines by last change with stale counts", () => {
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
    facts: [current("f1", "fine"), stale("f2", "unstamped", null), stale("f3", "unknown"), stale("f4", "changed", "abc", ["a.txt", "src/b.ts"])],
  };

  test("whole file with stale marks", () => {
    expect(mapFacts([file])).toBe(
      [
        "### map/area/s — S",
        "- [f1] fine",
        "- [f2] [stale: no stamp] unstamped",
        "- [f3] [stale: its commit is unknown here] unknown",
        "- [f4] [stale: changed a.txt, src/b.ts] changed",
      ].join("\n"),
    );
  });

  test("stale facts with reasons", () => {
    expect(staleFacts([file])).toEqual([
      { path: "map/area/s", id: "f2", text: "unstamped", reason: "no stamp" },
      { path: "map/area/s", id: "f3", text: "unknown", reason: "its commit is unknown here" },
      { path: "map/area/s", id: "f4", text: "changed", reason: "changed a.txt, src/b.ts" },
    ]);
  });
});

test("mapSubjectFiles", () => {
  expect(mapSubjectFiles([fileA, fileB])).toEqual({
    "map/area/a.md": "# map/area/a — A\n\n- [a1] a old\n- [a3] a new\n",
    "map/area/b.md": "# map/area/b — B\n\n(no current facts)\n",
  });
});

test("mapFactsOf marks stale facts and names missing paths", async () => {
  const { repository, firstCommit } = twoCommitRepository();
  const root = temporaryRoot();
  const text = factText("see a.txt:1", firstCommit);
  await seedMapFile(root, "map/waves/x", "X", [{ id: "x1", text }]);
  const result = await mapFactsOf(TEST_STORE, repository, ["map/waves/x", "map/waves/none", "not-a-map-path/a/b/c"], { root });
  expect(result).toBe(
    [
      `### map/waves/x — X\n- [x1] [stale: changed a.txt] ${text}`,
      "### map/waves/none (missing from the map)",
      "### not-a-map-path/a/b/c (missing from the map)",
    ].join("\n\n"),
  );
});
