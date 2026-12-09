import { afterEach, expect, test } from "bun:test";
import { headerComment, headerLine, readHeadersAt } from "./module-lines.ts";
import { cleanUpTestWorld, commitAll, createRepository, writeRepositoryFile } from "./test-support.ts";

afterEach(cleanUpTestWorld);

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

const commentCases: [string, string, string, string][] = [
  ["a JSDoc block", "a.ts", "/**\n * Title.\n *\n * - a\n *   - b\n */\ncode", "Title.\n\n- a\n  - b"],
  ["a one-line block", "a.ts", "/** ★ Entry point. */\ncode", "★ Entry point."],
  ["a run of line comments", "a.go", "//\n// Package a.\n//   - nested\n//\npackage a", "Package a.\n  - nested"],
  ["hash comments after a shebang", "run.sh", "#!/bin/bash\n\n# Runs.\n#   - x\nset -e", "Runs.\n  - x"],
  ["a Python docstring", "a.py", '"""\nLoad the data.\n\n- a\n  - b\n"""\nimport os', "Load the data.\n\n- a\n  - b"],
  ["a markup comment", "README.md", "<!--\n\n  The docs.\n    More.\n\n-->\n# Title", "The docs.\n  More."],
];

test.each(commentCases)("headerComment: %s", (_name, filePath, content, expected) => {
  expect(headerComment(filePath, content)).toBe(expected);
});

test.each(cases)("headerComment is undefined exactly where headerLine is: %s", (_name, filePath, content, line) => {
  expect(headerComment(filePath, content) === undefined).toBe(line === undefined);
});

test("readHeadersAt reads the content of the commit, not of the disk", async () => {
  const root = createRepository();
  writeRepositoryFile(root, "src/a.ts", "/**\n * Old header.\n *   - nested\n */\n");
  writeRepositoryFile(root, "src/plain.ts", "code\n");
  writeRepositoryFile(root, "data.json", "// no syntax\n");
  const commit = commitAll(root, "files");
  writeRepositoryFile(root, "src/a.ts", "// New header.\n");
  writeRepositoryFile(root, "src/new.ts", "// Only on disk.\n");

  const headers = await readHeadersAt(root, commit, ["src/", "src/a.ts", "src/plain.ts", "src/new.ts", "data.json"]);

  expect(headers).toEqual(new Map([["src/a.ts", "Old header.\n  - nested"]]));
});
