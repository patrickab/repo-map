import { expect, test } from "bun:test";
import { renderModuleMap } from "./render.ts";

test("renders indent, folders, ★, placeholders and skips unknown paths", () => {
  const paths = ["README.md", "ts/", "ts/git.ts", "ts/module-map/", "ts/module-map/tree.ts"];
  const descriptions = new Map([
    ["README.md", { line: "How to install and use repo-map" }],
    ["ts/git.ts", { line: "★ Git helpers, the only place that starts git" }],
    ["ts/module-map/", { line: "Module map: tree, descriptions, staleness" }],
    ["gone.ts", { line: "not in paths" }],
  ]);
  expect(renderModuleMap(paths, descriptions)).toBe(
    [
      "- README.md — How to install and use repo-map",
      "- ts/ — ?",
      "  - git.ts — ★ Git helpers, the only place that starts git",
      "  - module-map/ — Module map: tree, descriptions, staleness",
      "    - tree.ts — ?",
    ].join("\n") + "\n",
  );
});

test("no paths render the empty string", () => {
  expect(renderModuleMap([], new Map([["a", { line: "x" }]]))).toBe("");
});
