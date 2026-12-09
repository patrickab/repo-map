import { expect, test } from "bun:test";
import { headerLine } from "./module-lines.ts";

const LONG_LINE = "x".repeat(130);

const cases: [string, string, string, string | undefined][] = [
  ["a JSDoc block, its first text line", "a.ts", "/**\n * The tree of the map:\n * every file.\n */\nexport {};", "The tree of the map:"],
  ["a one-line block", "a.ts", "/** ★ Entry point. */\nimport x;", "★ Entry point."],
  ["a run of line comments", "a.go", "//\n// Package a does b.\n// More of it.\npackage a", "Package a does b."],
  ["shebang and blank lines skipped", "run.sh", "#!/bin/bash\n\n# Runs the gates.\nset -e", "Runs the gates."],
  ["a YAML comment", "factory.yaml", "# repo-map: the map.\nhooks: {}", "repo-map: the map."],
  ["a Python docstring", "a.py", '"""Load the data."""\nimport os', "Load the data."],
  ["a Python docstring in single quotes", "a.py", "'''\nLoad it.\n'''", "Load it."],
  ["a file without extension", "sub/Makefile", "## Build targets\nall:", "Build targets"],
  ["a dotfile", ".gitignore", "# Build output\ndist/", "Build output"],
  ["a markdown comment", "README.md", "<!-- The docs. -->\n# Title", "The docs."],
  ["an SQL comment", "schema.sql", "-- The tables.\ncreate table x;", "The tables."],
  ["a long line cut to 120 characters", "a.ts", `// ${LONG_LINE}`, `${"x".repeat(119)}…`],
  ["CRLF line ends", "a.ts", "// One\r\n// two\r\ncode", "One"],
  ["code before the comment", "a.ts", "import x;\n/** Late. */", undefined],
  ["an unclosed block", "a.ts", "/** never closed", undefined],
  ["an empty comment", "a.ts", "/** */\ncode", undefined],
  ["a markdown heading is no comment", "README.md", "# repo-map\ntext", undefined],
  ["an unknown extension", "data.json", "// looks like one", undefined],
];

test.each(cases)("headerLine: %s", (_name, filePath, content, expected) => {
  expect(headerLine(filePath, content)).toBe(expected);
});
