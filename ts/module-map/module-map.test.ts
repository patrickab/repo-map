import { afterEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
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
