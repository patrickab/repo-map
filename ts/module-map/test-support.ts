/** Shared test helpers of ts/module-map/: temporary repositories and store roots. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const temporaryDirs: string[] = [];
const originalStoreRoot = process.env.MEMORY_STORE_ROOT;

function createTemporaryDir(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  temporaryDirs.push(directory);
  return directory;
}

/** Run git in `root`, throw on a non-zero exit, answer trimmed stdout. */
export function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: root });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

/** Create a git repository in a fresh temporary directory; answer its absolute root. */
export function createRepository(): string {
  const root = createTemporaryDir("repo-map-module-map-");
  git(root, "init", "-q");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  return git(root, "rev-parse", "--show-toplevel");
}

export function writeRepositoryFile(root: string, path: string, content: string): void {
  const filePath = join(root, path);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

/** Stage everything, commit, answer the new HEAD sha. */
export function commitAll(root: string, message: string): string {
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

/** Set a fresh temporary directory as MEMORY_STORE_ROOT; answer it. */
export function useTemporaryStoreRoot(): string {
  const storeRoot = createTemporaryDir("repo-map-store-");
  process.env.MEMORY_STORE_ROOT = storeRoot;
  return storeRoot;
}

/** Remove every directory the helpers created and restore MEMORY_STORE_ROOT. */
export function cleanUpTestWorld(): void {
  for (const directory of temporaryDirs.splice(0)) rmSync(directory, { recursive: true, force: true });
  if (originalStoreRoot === undefined) delete process.env.MEMORY_STORE_ROOT;
  else process.env.MEMORY_STORE_ROOT = originalStoreRoot;
}
