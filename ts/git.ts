/**
 * The git helpers of repo-map: the only place that starts a git process.
 *
 * - Every helper reads only and throws on a failing git call, except isCommitKnown
 * - Commit-based helpers speak in paths relative to the repository root
 * - Reading at a commit (ignoredFilesAt, fileContentsAt) never writes the repository's index, working tree or refs,
 *   and starts a number of git processes that does not depend on the number of paths
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const NEWLINE_BYTE = 0x0a;
const BATCH_FORMAT = "%(objecttype) %(objectsize)";
// A found object's header; a missing one reads `<request> missing` and has no content after it.
const BATCH_OBJECT_HEADER = /^(\w+) (\d+)$/;

interface GitInput {
  stdin?: string;
  env?: Record<string, string>;
}

/** Run git with `args` in `directory` and return its raw stdout bytes; throw on a non-zero exit. */
async function runGitBytes(directory: string, args: string[], input: GitInput = {}): Promise<Uint8Array> {
  const gitProcess = Bun.spawn(["git", ...args], {
    cwd: directory,
    stdin: input.stdin === undefined ? "ignore" : new Blob([input.stdin]),
    stdout: "pipe",
    stderr: "pipe",
    env: input.env === undefined ? undefined : { ...Bun.env, ...input.env },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(gitProcess.stdout).arrayBuffer(),
    new Response(gitProcess.stderr).text(),
    gitProcess.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${directory} (exit ${exitCode}): ${stderr.trim()}`);
  }
  return new Uint8Array(stdout);
}

/** Run git with `args` in `directory` and return its stdout as text; throw on a non-zero exit. */
async function runGit(directory: string, args: string[], input: GitInput = {}): Promise<string> {
  return new TextDecoder().decode(await runGitBytes(directory, args, input));
}

/** Split NUL-separated git output into its non-empty entries. */
function splitNul(output: string): string[] {
  return output.split("\0").filter((entry) => entry.length > 0);
}

/** Absolute top-level of the worktree containing `directory`. */
export async function repositoryRoot(directory: string): Promise<string> {
  const output = await runGit(directory, ["rev-parse", "--show-toplevel"]);
  return output.trim();
}

/** Tracked paths of the index, relative to `repositoryDir`. */
export async function trackedFiles(repositoryDir: string): Promise<string[]> {
  return splitNul(await runGit(repositoryDir, ["ls-files", "-z"]));
}

/** Tracked paths of the index matching the gitignore patterns of `ignoreFile` (absolute; must exist). */
export async function ignoredTrackedFiles(repositoryDir: string, ignoreFile: string): Promise<string[]> {
  return splitNul(await runGit(repositoryDir, ["ls-files", "-z", "-c", "-i", `--exclude-from=${ignoreFile}`]));
}

/** File paths of the tree of `commit`, relative to the repository root. */
export async function trackedFilesAt(repositoryDir: string, commit: string): Promise<string[]> {
  return splitNul(await runGit(repositoryDir, ["ls-tree", "-r", "--full-tree", "--name-only", "-z", commit]));
}

/** Files of the tree of `commit` that match the gitignore patterns of the file `ignoreFilePath` of that same tree; [] when the tree has no such file. */
export async function ignoredFilesAt(repositoryDir: string, commit: string, ignoreFilePath: string): Promise<string[]> {
  const ignoreFileContents = await fileContentsAt(repositoryDir, commit, [ignoreFilePath]);
  const patterns = ignoreFileContents.get(ignoreFilePath);
  if (patterns === undefined) return [];
  const root = await repositoryRoot(repositoryDir);
  // A temporary index holds the commit's tree, so git matches the patterns without touching the repository's index.
  const scratchDir = mkdtempSync(join(tmpdir(), "repo-map-index-"));
  try {
    const ignoreFile = join(scratchDir, "ignore");
    writeFileSync(ignoreFile, patterns);
    const env = { GIT_INDEX_FILE: join(scratchDir, "index") };
    await runGit(root, ["read-tree", commit], { env });
    return splitNul(await runGit(root, ["ls-files", "-z", "-c", "-i", `--exclude-from=${ignoreFile}`], { env }));
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

/** The content of each of `paths` in the tree of `commit`; a path that is no file of the tree has no entry. */
export async function fileContentsAt(
  repositoryDir: string,
  commit: string,
  paths: readonly string[],
): Promise<Map<string, string>> {
  const tree = (await runGit(repositoryDir, ["rev-parse", "--verify", `${commit}^{tree}`])).trim();
  if (paths.length === 0) return new Map();
  const requests = paths.map((path) => `${tree}:${path}\n`).join("");
  const output = await runGitBytes(repositoryDir, ["cat-file", `--batch=${BATCH_FORMAT}`], { stdin: requests });
  return parseBlobContents(output, paths);
}

/** The blob contents of `git cat-file --batch` output, keyed by the path each answer was requested for. */
function parseBlobContents(output: Uint8Array, paths: readonly string[]): Map<string, string> {
  const decoder = new TextDecoder();
  const contents = new Map<string, string>();
  let offset = 0;
  for (const path of paths) {
    const headerEnd = output.indexOf(NEWLINE_BYTE, offset);
    const header = BATCH_OBJECT_HEADER.exec(decoder.decode(output.subarray(offset, headerEnd)));
    offset = headerEnd + 1;
    if (header === null) continue;
    const [, objectType, sizeText] = header;
    const contentEnd = offset + Number(sizeText);
    if (objectType === "blob") contents.set(path, decoder.decode(output.subarray(offset, contentEnd)));
    offset = contentEnd + 1;
  }
  return contents;
}

/** Full 40-character sha of HEAD. */
export async function headCommit(repositoryDir: string): Promise<string> {
  const output = await runGit(repositoryDir, ["rev-parse", "--verify", "HEAD"]);
  return output.trim();
}

/** Whether the repository holds a commit object for `commit`. */
export async function isCommitKnown(repositoryDir: string, commit: string): Promise<boolean> {
  try {
    await runGit(repositoryDir, ["cat-file", "-e", `${commit}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** Files that differ between `commit` and `tip`, a rename as both names. */
export async function changedFilesSince(
  repositoryDir: string,
  commit: string,
  tip: string = "HEAD",
): Promise<Set<string>> {
  const output = await runGit(repositoryDir, ["diff", "--name-only", "--no-renames", "-z", `${commit}..${tip}`]);
  return new Set(splitNul(output));
}

/** Primary checkout of the repository `directory` belongs to, also from a linked worktree. */
export async function primaryCheckoutDir(directory: string): Promise<string> {
  const output = await runGit(directory, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return dirname(output.trim());
}

/** Memory-store name of the repository: the primary checkout's directory name. */
export async function repoStoreName(directory: string): Promise<string> {
  return basename(await primaryCheckoutDir(directory));
}
