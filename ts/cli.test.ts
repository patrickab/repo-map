import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { repoStoreName } from "./git.ts";
import { readMap } from "./map-facts/read.ts";
import { staleFactsText } from "./map-facts/render.ts";
import { temporaryDir, temporaryRoot, twoCommitRepository } from "./map-facts/test-kit.ts";
import { mapWrite } from "./map-facts/write.ts";
import { readModuleMap } from "./module-map/index.ts";

const CLI_PATH = join(import.meta.dir, "cli.ts");
const NO_STALE_LINE = "No fact of the map is stale.";

interface CommandRun { exitCode: number; stdout: string; stderr: string }

/** Run the command as a process with `args` in `cwd`, its store root set to `root`. */
function runCommand(args: readonly string[], cwd: string, root: string): CommandRun {
  const result = Bun.spawnSync(["bun", CLI_PATH, ...args], { cwd, env: { ...process.env, MEMORY_STORE_ROOT: root } });
  return { exitCode: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

/** A two-commit repository with a stale fact about a.txt and a current one about b.txt, both stamped at the first commit. */
async function repositoryWithMap(): Promise<{ repository: string; root: string; store: string }> {
  const { repository, firstCommit } = twoCommitRepository();
  const root = temporaryRoot();
  const store = await repoStoreName(repository);
  const write = { store, repositoryDir: repository, commit: firstCommit, root };
  await mapWrite({ ...write, path: "map/repo/a", description: "A", text: "about a", files: ["a.txt"] });
  await mapWrite({ ...write, path: "map/repo/b", description: "B", text: "about b", files: ["b.txt"] });
  return { repository, root, store };
}

interface Case {
  name: string;
  run: () => Promise<{ result: CommandRun; expectedStdout: string; expectedExitCode: number; isStderrEmpty: boolean }>;
}

const cases: Case[] = [
  {
    name: "a stale and a current fact: module map and the stale fact",
    run: async () => {
      const { repository, root, store } = await repositoryWithMap();
      const staleSection = staleFactsText(await readMap(store, repository, { root }));
      const result = runCommand([repository], temporaryDir(), root);
      expect(result.stdout).toContain("about a");
      expect(result.stdout).not.toContain("about b");
      return { result, expectedStdout: `${await readModuleMap(repository)}\n${staleSection}\n`, expectedExitCode: 0, isStderrEmpty: true };
    },
  },
  {
    name: "no map in the root: module map and the no-stale line",
    run: async () => {
      const { repository } = twoCommitRepository();
      const result = runCommand([repository], temporaryDir(), temporaryRoot());
      return { result, expectedStdout: `${await readModuleMap(repository)}\n${NO_STALE_LINE}\n`, expectedExitCode: 0, isStderrEmpty: true };
    },
  },
  {
    name: "no argument, cwd inside the repository: the same output as with the path",
    run: async () => {
      const { repository, root } = await repositoryWithMap();
      const expectedStdout = runCommand([repository], temporaryDir(), root).stdout;
      return { result: runCommand([], repository, root), expectedStdout, expectedExitCode: 0, isStderrEmpty: true };
    },
  },
  {
    name: "no git repository: exit 1",
    run: async () => {
      const directory = temporaryDir();
      return { result: runCommand([directory], directory, temporaryRoot()), expectedStdout: "", expectedExitCode: 1, isStderrEmpty: false };
    },
  },
  {
    name: "unknown flag: exit 2",
    run: async () => {
      const { repository } = twoCommitRepository();
      return { result: runCommand(["--help"], repository, temporaryRoot()), expectedStdout: "", expectedExitCode: 2, isStderrEmpty: false };
    },
  },
  {
    name: "two paths: exit 2",
    run: async () => {
      const { repository } = twoCommitRepository();
      const result = runCommand([repository, repository], repository, temporaryRoot());
      return { result, expectedStdout: "", expectedExitCode: 2, isStderrEmpty: false };
    },
  },
];

describe("repo-map command", () => {
  for (const { name, run } of cases) {
    test(name, async () => {
      const { result, expectedStdout, expectedExitCode, isStderrEmpty } = await run();
      expect(result.exitCode).toBe(expectedExitCode);
      expect(result.stdout).toBe(expectedStdout);
      expect(result.stderr === "").toBe(isStderrEmpty);
    });
  }

  test("writes nothing to the store root", async () => {
    const { repository } = twoCommitRepository();
    const root = temporaryRoot();
    expect(runCommand([repository], repository, root).exitCode).toBe(0);
    expect(readdirSync(root)).toEqual([]);
  });
});
