/** Test support for ts/map-facts: temporary git repositories and memory-store roots, seeded map files. Tests only. */
import { afterEach } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createMemoryStore, readMemory } from "memory-store";
import { storedFactText } from "./fact.ts";

export const TEST_STORE = "repo";
export const UNKNOWN_SHA = "0123456789abcdef0123456789abcdef01234567";
const SEED_TIMESTAMP = "2024-01-01T00:00:00Z";

const temporaryDirs: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirs.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A fresh temporary directory, removed after the test. */
export function temporaryDir(prefix = "repo-map-facts-"): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  temporaryDirs.push(directory);
  return directory;
}

function git(directory: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: directory });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

/** An initialized, empty git repository with its own user config. */
export function createRepository(): string {
  const repository = temporaryDir();
  git(repository, "init", "-q");
  git(repository, "config", "user.name", "Test");
  git(repository, "config", "user.email", "test@example.com");
  return repository;
}

/** Write `files` (path -> content), delete `removedPaths`, commit and answer the commit's sha. */
export function commitFiles(repository: string, files: Record<string, string>, removedPaths: readonly string[] = []): string {
  for (const [path, content] of Object.entries(files)) {
    const target = join(repository, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  for (const path of removedPaths) rmSync(join(repository, path));
  git(repository, "add", "-A");
  git(repository, "commit", "-q", "-m", "commit");
  return git(repository, "rev-parse", "HEAD");
}

export interface TwoCommitRepository { repository: string; firstCommit: string; secondCommit: string }

/** A repository whose first commit holds a.txt and b.txt and whose second commit changes a.txt. */
export function twoCommitRepository(): TwoCommitRepository {
  const repository = createRepository();
  const firstCommit = commitFiles(repository, { "a.txt": "a\n", "b.txt": "b\n" });
  const secondCommit = commitFiles(repository, { "a.txt": "a changed\n" });
  return { repository, firstCommit, secondCommit };
}

/** A temporary memory-store root, handed to the functions under test as `root`. */
export function temporaryRoot(): string {
  return temporaryDir("repo-map-store-");
}

export interface SeededFact { id: string; text: string; updated?: string; retired?: boolean }

/** Write the map file `path` (`map/<area>/<subject>`) in memory-store's on-disk format, the store created with `map`. */
export async function seedMapFile(root: string, path: string, description: string, facts: readonly SeededFact[]): Promise<void> {
  await createMemoryStore(TEST_STORE, ["map"], { root });
  const storedFacts = facts.map(({ id, text, updated = SEED_TIMESTAMP, retired = false }) => ({
    id,
    text,
    created: updated,
    updated,
    retired: retired ? updated : null,
    superseded_by: null,
  }));
  const file = join(root, TEST_STORE, `${path}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ description, facts: storedFacts }, null, 2));
}

/** The stored text of the fact `body` about `files`, stamped at `commit`. */
export function factText(body: string, commit: string, files: readonly string[]): string {
  return storedFactText(body, files, commit);
}

/** The stored text of a fact stamped at `commit` before facts carried a files line. */
export function legacyFactText(text: string, commit: string): string {
  return `${text}\n(explored at ${commit})`;
}

/** The active facts `{id, text}` of the map file `path`, newest first. */
export async function storedFacts(root: string, path: string): Promise<{ id: string; text: string }[]> {
  const memory = await readMemory(TEST_STORE, path, { root });
  return memory.facts.map(({ id, text }) => ({ id, text }));
}
