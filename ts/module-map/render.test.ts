import { expect, test } from "bun:test";
import { renderModuleMap, selectDirectoryPaths } from "./render.ts";

test("renders indent, folders, ★, names without line and skips unknown paths", () => {
  const paths = ["README.md", "ts/", "ts/git.ts", "ts/module-map/", "ts/module-map/tree.ts"];
  const lines = new Map([
    ["README.md", "How to install and use repo-map"],
    ["ts/git.ts", "★ Git helpers, the only place that starts git"],
    ["ts/module-map/", "Module map: tree, lines, rendering"],
    ["gone.ts", "not in paths"],
  ]);
  expect(renderModuleMap(paths, lines)).toBe(
    [
      "- README.md — How to install and use repo-map",
      "- ts/",
      "  - git.ts — ★ Git helpers, the only place that starts git",
      "  - module-map/ — Module map: tree, lines, rendering",
      "    - tree.ts",
    ].join("\n") + "\n",
  );
});

test("no paths render the empty string", () => {
  expect(renderModuleMap([], new Map([["a", "x"]]))).toBe("");
});

test("a directory listed with its ancestor appears once, in tree order", () => {
  const paths = ["a.ts", "ts/", "ts/git.ts", "ts/module-map/", "ts/module-map/tree.ts"];
  expect(selectDirectoryPaths(paths, ["ts/module-map", "ts"])).toEqual([
    "ts/",
    "ts/git.ts",
    "ts/module-map/",
    "ts/module-map/tree.ts",
  ]);
});
