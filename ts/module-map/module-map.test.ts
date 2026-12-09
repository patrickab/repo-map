import { afterEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { RepoMapError } from "../types.ts";
import { readModuleMap } from "./index.ts";
import { cleanUpTestWorld, commitAll, createRepository, writeRepositoryFile } from "./test-support.ts";

afterEach(cleanUpTestWorld);

test("the module map shows header lines of files, leaves out tests, and follows the files on disk", async () => {
  const root = createRepository();
  writeRepositoryFile(root, "README.md", "# The project\n");
  writeRepositoryFile(root, "src/README.md", "# Sources of the program\n");
  writeRepositoryFile(root, "src/main.ts", "/** ★ Program entry. */\nmain();\n");
  writeRepositoryFile(root, "src/main.test.ts", "/** Tests. */\n");
  writeRepositoryFile(root, "src/util.ts", "export const x = 1;\n");
  writeRepositoryFile(root, "lib/a.ts", "// Lib a.\n");
  commitAll(root, "first");

  const expectedLines = [
    "- README.md",
    "- lib/",
    "  - a.ts — Lib a.",
    "- src/",
    "  - README.md",
    "  - main.ts — ★ Program entry.",
    "  - util.ts",
  ];
  expect(await readModuleMap(root)).toBe(`${expectedLines.join("\n")}\n`);

  writeRepositoryFile(root, "src/util.ts", "// Small helpers.\n");
  rmSync(join(root, "lib/a.ts"));
  const text = await readModuleMap(root);
  expect(text).toContain("  - util.ts — Small helpers.\n");
  expect(text).toContain("  - a.ts\n");
});

function createNestedRepository(): string {
  const root = createRepository();
  writeRepositoryFile(root, "README.md", "# The project\n");
  writeRepositoryFile(root, "lib/a.ts", "// Lib a.\n");
  writeRepositoryFile(root, "src/main.ts", "/** Program entry. */\n");
  writeRepositoryFile(root, "src/main.test.ts", "/** Tests. */\n");
  writeRepositoryFile(root, "src/core/model.ts", "// The model.\n");
  writeRepositoryFile(root, "src/core/deep/inner.ts", "// Inner.\n");
  writeRepositoryFile(root, "src/core/tests/helper.ts", "// Test helper.\n");
  writeRepositoryFile(root, "src/ui/view.ts", "// The view.\n");
  commitAll(root, "first");
  return root;
}

test("a narrow module map shows listed directories, their ancestors' folder lines, own files and child folders", async () => {
  const root = createNestedRepository();
  const cases: { directories: string[]; expectedLines: string[] }[] = [
    {
      directories: ["src/core"],
      expectedLines: ["- src/", "  - core/", "    - deep/", "    - model.ts — The model."],
    },
    {
      directories: ["src/core", "src/ui"],
      expectedLines: ["- src/", "  - core/", "    - deep/", "    - model.ts — The model.", "  - ui/", "    - view.ts — The view."],
    },
    {
      directories: [""],
      expectedLines: ["- README.md", "- lib/", "- src/"],
    },
    {
      directories: ["src"],
      expectedLines: ["- src/", "  - core/", "  - main.ts — Program entry.", "  - ui/"],
    },
  ];
  for (const { directories, expectedLines } of cases) {
    expect(await readModuleMap(root, { directories })).toBe(`${expectedLines.join("\n")}\n`);
  }
});

test("a narrow module map refuses a directory that is not a folder of the tree", async () => {
  const root = createNestedRepository();
  for (const directory of ["nope", "src/main.ts", "src/core/tests"]) {
    const read = readModuleMap(root, { directories: [directory] });
    await expect(read).rejects.toBeInstanceOf(RepoMapError);
    await expect(read).rejects.toMatchObject({ code: "no_such_directory", message: expect.stringContaining(directory) });
  }
});

test("without directories the module map is the whole map", async () => {
  const root = createNestedRepository();
  expect(await readModuleMap(root, {})).toBe(await readModuleMap(root));
});
