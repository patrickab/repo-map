import { afterEach, expect, test } from "bun:test";
import { readModuleMap, removeDescriptions, staleEntries, writeDescriptions } from "./index.ts";
import { cleanUpTestWorld, commitAll, createRepository, git, useTemporaryStoreRoot, writeRepositoryFile } from "./test-support.ts";

afterEach(cleanUpTestWorld);

test("the module map renders descriptions and follows the repository through a commit and a removal", async () => {
  useTemporaryStoreRoot();
  const root = createRepository();
  writeRepositoryFile(root, "README.md", "readme");
  writeRepositoryFile(root, "src/main.ts", "main");
  writeRepositoryFile(root, "src/util.ts", "util");
  commitAll(root, "first");
  await writeDescriptions(
    root,
    [
      { path: "src/main.ts", line: "★ Program entry" },
      { path: "src/", line: "Sources" },
    ],
    "tester",
  );

  expect(await readModuleMap(root)).toBe("- README.md — ?\n- src/ — Sources\n  - main.ts — ★ Program entry\n  - util.ts — ?\n");

  git(root, "rm", "-q", "src/main.ts");
  writeRepositoryFile(root, "src/extra.ts", "extra");
  commitAll(root, "second");

  const text = await readModuleMap(root);
  expect(text).toContain("extra.ts — ?");
  expect(text).not.toContain("main.ts");
  const entries = await staleEntries(root);
  const reasonOf = (path: string) => entries.find((entry) => entry.path === path)?.reason;
  expect(reasonOf("src/main.ts")).toBe("gone");
  expect(reasonOf("src/")).toBe("changed");
  for (const path of ["src/extra.ts", "README.md", "src/util.ts"]) expect(reasonOf(path)).toBe("missing");

  await removeDescriptions(root, ["src/main.ts"], "tester");
  expect((await staleEntries(root)).some((entry) => entry.path === "src/main.ts")).toBe(false);
});
