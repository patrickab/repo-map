import { describe, expect, test } from "bun:test";
import type { StaleReason } from "../types.ts";
import type { Baseline } from "./overviews.ts";
import { pageBaseline, staleReasons } from "./staleness.ts";

const stored: Baseline = {
  files: { "ts/a.ts": "d-a", "ts/b.ts": null },
  children: { "ts/sub": "d-sub", "ts/empty": null },
};

const cases: { name: string; current: Baseline; expected: StaleReason[] }[] = [
  { name: "equal baselines give none", current: structuredClone(stored), expected: [] },
  {
    name: "file_added",
    current: { ...stored, files: { ...stored.files, "ts/c.ts": null } },
    expected: [{ kind: "file_added", path: "ts/c.ts" }],
  },
  {
    name: "file_removed",
    current: { ...stored, files: { "ts/a.ts": "d-a" } },
    expected: [{ kind: "file_removed", path: "ts/b.ts" }],
  },
  {
    name: "header_changed",
    current: { ...stored, files: { ...stored.files, "ts/b.ts": "d-b" } },
    expected: [{ kind: "header_changed", path: "ts/b.ts" }],
  },
  {
    name: "child_added",
    current: { ...stored, children: { ...stored.children, "ts/new": null } },
    expected: [{ kind: "child_added", path: "ts/new" }],
  },
  {
    name: "child_removed",
    current: { ...stored, children: { "ts/sub": "d-sub" } },
    expected: [{ kind: "child_removed", path: "ts/empty" }],
  },
  {
    name: "child_overview_replaced",
    current: { ...stored, children: { ...stored.children, "ts/sub": "d-sub-2" } },
    expected: [{ kind: "child_overview_replaced", path: "ts/sub" }],
  },
  {
    name: "several together, by path then kind",
    current: {
      files: { "ts/a.ts": null, "ts/z.ts": "d-z", "ts/sub.ts": null },
      children: { "ts/sub": "d-sub", "ts/a": null },
    },
    expected: [
      { kind: "child_added", path: "ts/a" },
      { kind: "header_changed", path: "ts/a.ts" },
      { kind: "file_removed", path: "ts/b.ts" },
      { kind: "child_removed", path: "ts/empty" },
      { kind: "file_added", path: "ts/sub.ts" },
      { kind: "file_added", path: "ts/z.ts" },
    ],
  },
];

describe("staleReasons", () => {
  test.each(cases)("$name", ({ current, expected }) => {
    expect(staleReasons(stored, current)).toEqual(expected);
  });

  test("a path named like an object property is still compared as a path", () => {
    const current: Baseline = { files: { constructor: null }, children: {} };
    expect(staleReasons({ files: {}, children: {} }, current)).toEqual([{ kind: "file_added", path: "constructor" }]);
  });
});

describe("pageBaseline", () => {
  test("the same text gives the same digest, another text another, no text null", () => {
    const files = [
      { path: "ts/a.ts", header: "Alpha." },
      { path: "ts/b.ts", header: null },
    ];
    const baseline = pageBaseline(files, new Map([["ts/sub", "Alpha."], ["ts/empty", null]]));
    const changed = pageBaseline([{ path: "ts/a.ts", header: "Beta." }], new Map());

    expect(baseline.files["ts/a.ts"]).toBe(baseline.children["ts/sub"] as string);
    expect(baseline.files["ts/b.ts"]).toBeNull();
    expect(baseline.children["ts/empty"]).toBeNull();
    expect(changed.files["ts/a.ts"]).not.toBe(baseline.files["ts/a.ts"] as string);
  });
});
