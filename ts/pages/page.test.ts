import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  cleanUpTestWorld,
  commitAll,
  createRepository,
  createTemporaryDirectory,
  git,
  writeRepositoryFile,
} from "../module-map/test-support.ts";
import { RepoMapError, type Author, type Overview, type OverviewWrite, type StaleReason, type WriteResult } from "../types.ts";
import { readPage, writeOverview } from "./page.ts";

afterEach(cleanUpTestWorld);

const STORE = "repo";
const MAX_TEXT_CHARACTERS = 4_000;
const coder: Author = { role: "coder", id: "c-1" };
const scout: Author = { role: "scout", id: "s-2" };

/** A repository with sources, a child folder, tests and an ignored folder, plus an empty store root. */
interface World {
  repositoryDir: string;
  storeRoot: string;
  firstCommit: string;
}

function createWorld(): World {
  const repositoryDir = createRepository();
  writeRepositoryFile(repositoryDir, ".repomapignore", "ts/gen/\n");
  writeRepositoryFile(repositoryDir, "ts/a.ts", "/** Alpha module. */\nexport const a = 1;\n");
  writeRepositoryFile(repositoryDir, "ts/b.ts", "// Beta.\nexport const b = 2;\n");
  writeRepositoryFile(repositoryDir, "ts/plain.ts", "export const plain = 3;\n");
  writeRepositoryFile(repositoryDir, "ts/a.test.ts", "// Alpha tests.\n");
  writeRepositoryFile(repositoryDir, "ts/tests/helper.ts", "// Helper.\n");
  writeRepositoryFile(repositoryDir, "ts/gen/out.ts", "// Generated.\n");
  writeRepositoryFile(repositoryDir, "ts/sub/c.ts", "/** Gamma. */\n");
  const firstCommit = commitAll(repositoryDir, "initial");
  return { repositoryDir, storeRoot: createTemporaryDirectory(), firstCommit };
}

function read(world: World, directory: string, commit?: string) {
  return readPage(world.repositoryDir, directory, { store: STORE, root: world.storeRoot, commit });
}

function write(world: World, request: Pick<OverviewWrite, "directory" | "base"> & Partial<OverviewWrite>): Promise<WriteResult> {
  return writeOverview({ repositoryDir: world.repositoryDir, store: STORE, root: world.storeRoot, author: coder, ...request });
}

function writtenOf(result: WriteResult): Overview {
  if (!result.ok) throw new Error(`expected a written overview, got stale_base with ${JSON.stringify(result.current)}`);
  return result.overview;
}

/** Write a first overview of `directory`; answer it. */
async function writeFirst(world: World, directory: string, text: string): Promise<Overview> {
  return writtenOf(await write(world, { directory, base: null, text }));
}

async function expectRepoMapError(promise: Promise<unknown>, code: RepoMapError["code"]): Promise<void> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RepoMapError);
  expect((error as RepoMapError).code).toBe(code);
}

describe("readPage", () => {
  test("shows the own files with the headers of the commit, the children and no tests, whatever the disk holds", async () => {
    const world = createWorld();
    writeRepositoryFile(world.repositoryDir, "ts/a.ts", "/** Alpha v2. */\n");
    const secondCommit = commitAll(world.repositoryDir, "second");
    writeRepositoryFile(world.repositoryDir, "ts/a.ts", "/** Alpha on disk. */\n");
    writeRepositoryFile(world.repositoryDir, "ts/disk-only.ts", "// Not committed.\n");

    const atFirst = await read(world, "ts", world.firstCommit);
    const atHead = await read(world, "ts");

    expect(atFirst).toEqual({
      directory: "ts",
      commit: world.firstCommit,
      overview: null,
      files: [
        { path: "ts/a.ts", header: "Alpha module." },
        { path: "ts/b.ts", header: "Beta." },
        { path: "ts/plain.ts", header: null },
      ],
      children: [{ path: "ts/sub", overviewLine: null }],
    });
    expect(atHead.commit).toBe(secondCommit);
    expect(atHead.files[0]).toEqual({ path: "ts/a.ts", header: "Alpha v2." });
  });

  test("the root page holds the root files and the top-level folders", async () => {
    const world = createWorld();
    const page = await read(world, "");
    expect(page.files).toEqual([{ path: ".repomapignore", header: null }]);
    expect(page.children).toEqual([{ path: "ts", overviewLine: null }]);
  });

  test("a child shows the first line of its overview", async () => {
    const world = createWorld();
    await writeFirst(world, "ts/sub", "Gamma folder.\nMore detail.");
    expect((await read(world, "ts")).children).toEqual([{ path: "ts/sub", overviewLine: "Gamma folder." }]);
  });

  test.each(["nope", "ts/tests", "ts/gen", "ts/a.ts", "./ts", "ts/"])("%p is no_such_directory", async (directory) => {
    const world = createWorld();
    await expectRepoMapError(read(world, directory), "no_such_directory");
  });

  test("a read leaves the store root empty", async () => {
    const world = createWorld();
    await read(world, "ts");
    expect(readdirSync(world.storeRoot)).toEqual([]);
  });

  test("the overview of a removed directory shows neither as page nor as child line", async () => {
    const world = createWorld();
    await writeFirst(world, "ts/sub", "Gamma folder.");
    rmSync(join(world.repositoryDir, "ts/sub"), { recursive: true });
    commitAll(world.repositoryDir, "remove sub");

    expect((await read(world, "ts")).children).toEqual([]);
    await expectRepoMapError(read(world, "ts/sub"), "no_such_directory");
  });
});

/** A change to the repository after the overview of "ts" was written, and the reasons it gives. */
interface StalenessCase {
  name: string;
  before?: (world: World) => Promise<void>;
  change: (world: World) => Promise<void>;
  expected: StaleReason[];
}

const commitFile = (path: string, content: string) => async (world: World) => {
  writeRepositoryFile(world.repositoryDir, path, content);
  commitAll(world.repositoryDir, `write ${path}`);
};

const commitRemoval = (path: string) => async (world: World) => {
  rmSync(join(world.repositoryDir, path), { recursive: true });
  commitAll(world.repositoryDir, `remove ${path}`);
};

const writeSubOverview = async (world: World) => {
  await writeFirst(world, "ts/sub", "Gamma folder.");
};

const stalenessCases: StalenessCase[] = [
  { name: "a file came", change: commitFile("ts/new.ts", "// New.\n"), expected: [{ kind: "file_added", path: "ts/new.ts" }] },
  { name: "a file went", change: commitRemoval("ts/b.ts"), expected: [{ kind: "file_removed", path: "ts/b.ts" }] },
  {
    name: "a header changed",
    change: commitFile("ts/a.ts", "/** Alpha changed. */\nexport const a = 1;\n"),
    expected: [{ kind: "header_changed", path: "ts/a.ts" }],
  },
  { name: "a child directory came", change: commitFile("ts/more/x.ts", "// X.\n"), expected: [{ kind: "child_added", path: "ts/more" }] },
  { name: "a child directory went", change: commitRemoval("ts/sub"), expected: [{ kind: "child_removed", path: "ts/sub" }] },
  {
    name: "a child's text was first written",
    change: writeSubOverview,
    expected: [{ kind: "child_overview_replaced", path: "ts/sub" }],
  },
  {
    name: "a child's text changed",
    before: writeSubOverview,
    change: async (world) => {
      const child = (await read(world, "ts/sub")).overview as Overview;
      writtenOf(await write(world, { directory: "ts/sub", base: child.version, text: "Gamma, rewritten." }));
    },
    expected: [{ kind: "child_overview_replaced", path: "ts/sub" }],
  },
  {
    name: "only code below a header changed",
    change: commitFile("ts/a.ts", "/** Alpha module. */\nexport const a = 42;\n"),
    expected: [],
  },
  {
    name: "the commit was amended with the same content",
    change: async (world) => {
      git(world.repositoryDir, "commit", "-q", "--amend", "-m", "amended");
    },
    expected: [],
  },
  {
    name: "a child was confirmed",
    before: writeSubOverview,
    change: async (world) => {
      const child = (await read(world, "ts/sub")).overview as Overview;
      writtenOf(await write(world, { directory: "ts/sub", base: child.version, author: scout }));
    },
    expected: [],
  },
];

describe("writeOverview staleness", () => {
  test.each(stalenessCases)("$name", async ({ before, change, expected }) => {
    const world = createWorld();
    await before?.(world);
    const written = await writeFirst(world, "ts", "The sources.");
    expect(written.stale).toEqual([]);
    expect((await read(world, "ts")).overview?.stale).toEqual([]);

    await change(world);

    expect((await read(world, "ts")).overview?.stale).toEqual(expected);
  });
});

describe("writeOverview", () => {
  test("a confirm keeps the text, takes the new author and clears the reasons", async () => {
    const world = createWorld();
    const first = await writeFirst(world, "ts", "The sources.");
    await commitFile("ts/new.ts", "// New.\n")(world);

    const confirmed = writtenOf(await write(world, { directory: "ts", base: first.version, author: scout }));

    expect(confirmed).toMatchObject({ text: "The sources.", author: scout, stale: [] });
    expect(confirmed.version).not.toBe(first.version);
    expect((await read(world, "ts")).overview).toEqual(confirmed);
  });

  test("an older base answers stale_base with the newer text and stores nothing", async () => {
    const world = createWorld();
    const first = await writeFirst(world, "ts", "First.");
    const second = writtenOf(await write(world, { directory: "ts", base: first.version, text: "Second." }));

    const refused = await write(world, { directory: "ts", base: first.version, text: "Third." });

    expect(refused).toEqual({ ok: false, reason: "stale_base", current: second });
    expect((await read(world, "ts")).overview).toEqual(second);
  });

  test("of two first writes the second answers stale_base with the first text and stores nothing", async () => {
    const world = createWorld();
    const first = await writeFirst(world, "ts", "First.");

    const refused = await write(world, { directory: "ts", base: null, text: "Also first." });

    expect(refused).toEqual({ ok: false, reason: "stale_base", current: first });
    expect((await read(world, "ts")).overview).toEqual(first);
  });

  test("stores the text trimmed", async () => {
    const world = createWorld();
    expect((await writeFirst(world, "ts", "  The sources.\n\n")).text).toBe("The sources.");
  });

  const refusedWrites: { name: string; request: Partial<OverviewWrite>; code: RepoMapError["code"] }[] = [
    { name: "an empty text", request: { text: "  \n " }, code: "invalid_text" },
    { name: "an oversized text", request: { text: "x".repeat(MAX_TEXT_CHARACTERS + 1) }, code: "invalid_text" },
    { name: "an empty author role", request: { author: { role: " ", id: "c-1" } }, code: "invalid_author" },
    { name: "a two-line author id", request: { author: { role: "coder", id: "c\n1" } }, code: "invalid_author" },
    { name: "an unknown directory", request: { directory: "nope" }, code: "no_such_directory" },
    { name: "a confirm without overview", request: { text: undefined }, code: "no_overview" },
    { name: "a base without overview", request: { base: "v-unknown" }, code: "no_overview" },
  ];

  test.each(refusedWrites)("$name is refused and stores no overview", async ({ request, code }) => {
    const world = createWorld();
    await expectRepoMapError(write(world, { directory: "ts", base: null, text: "The sources.", ...request }), code);
    expect((await read(world, "ts")).overview).toBeNull();
  });

  test("a text of exactly the limit is stored", async () => {
    const world = createWorld();
    const text = "x".repeat(MAX_TEXT_CHARACTERS);
    expect((await writeFirst(world, "ts", text)).text).toBe(text);
  });
});
