import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { repoStoreName } from "./git.ts";
import { cleanUpTestWorld, commitAll, createRepository, createTemporaryDirectory, writeRepositoryFile } from "./module-map/test-support.ts";
import { readPage, writeOverview } from "./pages/page.ts";
import { renderPage } from "./pages/render.ts";

afterEach(cleanUpTestWorld);

const CLI_PATH = join(import.meta.dir, "cli.ts");

interface CommandRun { exitCode: number; stdout: string; stderr: string }

/** Run the command as a process with `args` in `cwd`, its store root set to `root`. */
function runCommand(args: readonly string[], cwd: string, root: string): CommandRun {
  const result = Bun.spawnSync(["bun", CLI_PATH, ...args], { cwd, env: { ...process.env, MEMORY_STORE_ROOT: root } });
  return { exitCode: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

/** A committed repository with a root file and the folder `ts`, plus an empty store root. */
function createWorld(): { repository: string; root: string } {
  const repository = createRepository();
  writeRepositoryFile(repository, "README.md", "# Readme\n");
  writeRepositoryFile(repository, "ts/a.ts", "/** Alpha module. */\nexport const a = 1;\n");
  commitAll(repository, "initial");
  return { repository, root: createTemporaryDirectory() };
}

/** renderPage of `directory`, read with the store the command uses. */
async function expectedPage(repository: string, root: string, directory: string): Promise<string> {
  const store = await repoStoreName(repository);
  return renderPage(await readPage(repository, directory, { store, root }));
}

interface Case {
  name: string;
  run: () => Promise<{ result: CommandRun; expectedStdout: string; expectedExitCode: number; isStderrEmpty: boolean }>;
}

const cases: Case[] = [
  {
    name: "no directory: the root's page",
    run: async () => {
      const { repository, root } = createWorld();
      const result = runCommand([repository], createTemporaryDirectory(), root);
      return { result, expectedStdout: await expectedPage(repository, root, ""), expectedExitCode: 0, isStderrEmpty: true };
    },
  },
  {
    name: "a directory: its page with the written overview",
    run: async () => {
      const { repository, root } = createWorld();
      const store = await repoStoreName(repository);
      const author = { role: "coder", id: "c-1" };
      await writeOverview({ repositoryDir: repository, store, root, directory: "ts", base: null, author, text: "The sources." });
      const result = runCommand([repository, "ts"], createTemporaryDirectory(), root);
      expect(result.stdout).toContain("The sources.");
      return { result, expectedStdout: await expectedPage(repository, root, "ts"), expectedExitCode: 0, isStderrEmpty: true };
    },
  },
  {
    name: "no argument, cwd inside the repository: the same output as with the path",
    run: async () => {
      const { repository, root } = createWorld();
      const expectedStdout = runCommand([repository], createTemporaryDirectory(), root).stdout;
      return { result: runCommand([], join(repository, "ts"), root), expectedStdout, expectedExitCode: 0, isStderrEmpty: true };
    },
  },
  {
    name: "unknown directory: exit 1",
    run: async () => {
      const { repository, root } = createWorld();
      const result = runCommand([repository, "missing"], repository, root);
      return { result, expectedStdout: "", expectedExitCode: 1, isStderrEmpty: false };
    },
  },
  {
    name: "no git repository: exit 1",
    run: async () => {
      const directory = createTemporaryDirectory();
      const result = runCommand([directory], directory, createTemporaryDirectory());
      return { result, expectedStdout: "", expectedExitCode: 1, isStderrEmpty: false };
    },
  },
  {
    name: "unknown flag: exit 2",
    run: async () => {
      const { repository, root } = createWorld();
      return { result: runCommand(["--help"], repository, root), expectedStdout: "", expectedExitCode: 2, isStderrEmpty: false };
    },
  },
  {
    name: "a third argument: exit 2",
    run: async () => {
      const { repository, root } = createWorld();
      const result = runCommand([repository, "ts", "extra"], repository, root);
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

  test("writes nothing to the store root", () => {
    const { repository, root } = createWorld();
    expect(runCommand([repository, "ts"], repository, root).exitCode).toBe(0);
    expect(readdirSync(root)).toEqual([]);
  });
});
