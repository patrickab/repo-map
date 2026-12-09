/**
 * The tree of the module map: every tracked file and its folders, minus test files and what .repomapignore excludes.
 *
 * - Consumes the git helpers of ts/git.ts; provides ModuleTree and readTree
 * - A folder path ends in '/'; all paths are root-relative and sorted
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ignoredTrackedFiles, repositoryRoot, trackedFiles } from "../git.ts";

const IGNORE_FILE_NAME = ".repomapignore";
const TEST_FILE_NAMES = [/\.test\./, /\.spec\./, /_test\./, /^test_.*\.py$/];
const TEST_FOLDER_NAMES = new Set(["test", "tests", "__tests__"]);

export interface ModuleTree {
  paths: string[];
  excluded: string[];
}

/** Folders above `files`, each with a trailing '/'. */
function foldersAbove(files: string[]): Set<string> {
  const folders = new Set<string>();
  for (const file of files) {
    const segments = file.split("/").slice(0, -1);
    for (let depth = 1; depth <= segments.length; depth++) {
      folders.add(`${segments.slice(0, depth).join("/")}/`);
    }
  }
  return folders;
}

async function readIgnoredFiles(root: string): Promise<Set<string>> {
  const ignoreFile = join(root, IGNORE_FILE_NAME);
  if (!existsSync(ignoreFile)) return new Set();
  return new Set(await ignoredTrackedFiles(root, ignoreFile));
}

/** Whether `file` is a test: named `*.test.*`, `*.spec.*`, `*_test.*` or `test_*.py`, or inside a test folder. */
function isTestFile(file: string): boolean {
  const segments = file.split("/");
  const fileName = segments.at(-1) ?? "";
  const hasTestName = TEST_FILE_NAMES.some((pattern) => pattern.test(fileName));
  const isInTestFolder = segments.slice(0, -1).some((segment) => TEST_FOLDER_NAMES.has(segment));
  return hasTestName || isInTestFolder;
}

/** Read the whole repository's module tree from the index. */
export async function readTree(repositoryDir: string): Promise<ModuleTree> {
  const root = await repositoryRoot(repositoryDir);
  const tracked = await trackedFiles(root);
  const ignored = new Set([...tracked.filter(isTestFile), ...(await readIgnoredFiles(root))]);

  const keptFiles = tracked.filter((file) => !ignored.has(file));
  const keptFolders = foldersAbove(keptFiles);
  const paths = [...keptFiles, ...keptFolders].sort();

  const ignoredFiles = [...ignored];
  const emptiedFolders = [...foldersAbove(ignoredFiles)].filter((folder) => !keptFolders.has(folder));
  const excluded = [...ignoredFiles, ...emptiedFolders].sort();
  return { paths, excluded };
}
