import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  changedFilesSince,
  changedLineCount,
  headCommit,
  ignoredTrackedFiles,
  isCommitKnown,
  primaryCheckoutDir,
  repoStoreName,
  repositoryRoot,
  trackedFiles,
  trackedFilesAt,
} from "./git.ts";

const UNKNOWN_SHA = "0123456789abcdef0123456789abcdef01234567";
const temporaryDirs: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function git(directory: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: directory });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

/** Create an initialized repository in a fresh temporary directory, under `name` when given. */
function createRepository(name = "repo"): string {
  const parent = mkdtempSync(join(tmpdir(), "repo-map-git-"));
  temporaryDirs.push(parent);
  const root = join(parent, name);
  mkdirSync(root);
  git(root, "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  return root;
}

function writeFile(root: string, path: string, content: string | Uint8Array): void {
  writeFileSync(join(root, path), content);
}

function commitAll(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

describe("trackedFiles, trackedFilesAt, repositoryRoot", () => {
  test("list index and commit paths verbatim and find the top-level", async () => {
    const root = createRepository();
    mkdirSync(join(root, "sub dir"));
    writeFile(root, "a.txt", "a\n");
    writeFile(root, "sub dir/b ü.txt", "b\n");
    const firstCommit = commitAll(root, "first");
    writeFile(root, "c.txt", "c\n");
    git(root, "add", "c.txt");

    expect(new Set(await trackedFiles(root))).toEqual(new Set(["a.txt", "sub dir/b ü.txt", "c.txt"]));
    expect(new Set(await trackedFilesAt(root, firstCommit))).toEqual(new Set(["a.txt", "sub dir/b ü.txt"]));
    expect(realpathSync(await repositoryRoot(join(root, "sub dir")))).toBe(realpathSync(root));
  });
});

describe("ignoredTrackedFiles", () => {
  test("answers tracked files the ignore file matches and rejects a missing file", async () => {
    const root = createRepository();
    mkdirSync(join(root, "docs/sub"), { recursive: true });
    mkdirSync(join(root, "src"));
    for (const path of ["docs/a.md", "docs/sub/b.md", "a.lock", "keep.lock", "src/x.ts"]) writeFile(root, path, "x\n");
    commitAll(root, "files");
    const ignoreFile = join(root, "..", "ignore");
    writeFileSync(ignoreFile, "docs/\n*.lock\n!keep.lock\n");

    const ignored = await ignoredTrackedFiles(root, ignoreFile);

    expect(new Set(ignored)).toEqual(new Set(["docs/a.md", "docs/sub/b.md", "a.lock"]));
    await expect(ignoredTrackedFiles(root, join(root, "..", "missing"))).rejects.toThrow();
  });
});

describe("headCommit, isCommitKnown", () => {
  test("read HEAD and tell known from unknown commits", async () => {
    const root = createRepository();
    writeFile(root, "a.txt", "a\n");
    commitAll(root, "first");

    const head = await headCommit(root);
    expect(head).toMatch(/^[0-9a-f]{40}$/);
    expect(head).toBe(git(root, "rev-parse", "HEAD"));
    expect(await isCommitKnown(root, head)).toBe(true);
    expect(await isCommitKnown(root, UNKNOWN_SHA)).toBe(false);
    expect(await isCommitKnown(root, "not a commit")).toBe(false);
  });
});

describe("changedFilesSince", () => {
  test("names modified, added and deleted files between commits", async () => {
    const root = createRepository();
    writeFile(root, "a.txt", "a\n");
    writeFile(root, "old.txt", "old\n");
    writeFile(root, "keep.txt", "keep\n");
    const firstCommit = commitAll(root, "first");
    writeFile(root, "a.txt", "a changed\n");
    const secondCommit = commitAll(root, "second");
    writeFile(root, "new.txt", "new\n");
    unlinkSync(join(root, "old.txt"));
    commitAll(root, "third");

    expect(await changedFilesSince(root, firstCommit)).toEqual(new Set(["a.txt", "new.txt", "old.txt"]));
    expect(await changedFilesSince(root, firstCommit, secondCommit)).toEqual(new Set(["a.txt"]));
    await expect(changedFilesSince(root, UNKNOWN_SHA)).rejects.toThrow(Error);
  });
});

describe("changedLineCount", () => {
  test("counts added plus deleted lines, binaries as 0, names literally", async () => {
    const root = createRepository();
    writeFile(root, "a.txt", "one\ntwo\n");
    writeFile(root, "same.txt", "same\n");
    writeFile(root, "image.bin", new Uint8Array([0, 1, 2, 0, 3]));
    writeFile(root, "gone.txt", "1\n2\n3\n");
    writeFile(root, "star*.txt", "s\n");
    writeFile(root, "starx.txt", "x\n");
    const firstCommit = commitAll(root, "first");
    writeFile(root, "a.txt", "one\nthree\nfour\n");
    writeFile(root, "image.bin", new Uint8Array([0, 9, 9, 0, 9]));
    unlinkSync(join(root, "gone.txt"));
    writeFile(root, "star*.txt", "s\nt\n");
    writeFile(root, "starx.txt", "x\ny\nz\n");
    commitAll(root, "second");

    const expectedCounts: [string, number][] = [
      ["a.txt", 3],
      ["same.txt", 0],
      ["image.bin", 0],
      ["gone.txt", 3],
      ["star*.txt", 1],
    ];
    for (const [file, expectedCount] of expectedCounts) {
      expect(await changedLineCount(root, file, firstCommit)).toBe(expectedCount);
    }
  });
});

describe("primaryCheckoutDir, repoStoreName", () => {
  test("answer the primary checkout from itself, a subdirectory and a linked worktree", async () => {
    const root = createRepository("primary-repo");
    mkdirSync(join(root, "sub"));
    writeFile(root, "sub/a.txt", "a\n");
    commitAll(root, "first");
    const worktreeParent = mkdtempSync(join(tmpdir(), "repo-map-worktree-"));
    temporaryDirs.push(worktreeParent);
    const worktree = join(worktreeParent, "linked-tree");
    git(root, "worktree", "add", "-q", worktree);

    for (const directory of [root, join(root, "sub"), worktree]) {
      expect(realpathSync(await primaryCheckoutDir(directory))).toBe(realpathSync(root));
      expect(await repoStoreName(directory)).toBe("primary-repo");
    }
  });
});
