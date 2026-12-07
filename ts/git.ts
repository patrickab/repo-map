/**
 * The git helpers of repo-map: the only place that starts a git process.
 *
 * - Every helper reads only and throws on a failing git call, except isCommitKnown
 * - Commit-based helpers speak in paths relative to the repository root
 */
import { basename, dirname } from "node:path";

const BINARY_COUNT_MARK = "-";

/** Run git with `args` in `directory` and return its raw stdout; throw on a non-zero exit. */
async function runGit(directory: string, args: string[]): Promise<string> {
  const process = Bun.spawn(["git", ...args], { cwd: directory, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
    process.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${directory} (exit ${exitCode}): ${stderr.trim()}`);
  }
  return stdout;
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
  return splitNul(await runGit(repositoryDir, ["ls-tree", "-r", "--name-only", "-z", commit]));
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

/** Added plus deleted lines of `file` between `commit` and HEAD; 0 for a binary or unchanged file. `repositoryDir` must be the repository root: `file` is resolved against it. */
export async function changedLineCount(repositoryDir: string, file: string, commit: string): Promise<number> {
  const output = await runGit(repositoryDir, [
    "--literal-pathspecs",
    "diff",
    "--numstat",
    "--no-renames",
    `${commit}..HEAD`,
    "--",
    file,
  ]);
  let lineCount = 0;
  for (const line of output.split("\n").filter((entry) => entry.length > 0)) {
    const [added, deleted] = line.split("\t");
    const isBinary = added === BINARY_COUNT_MARK || deleted === BINARY_COUNT_MARK;
    if (isBinary) continue;
    lineCount += Number(added) + Number(deleted);
  }
  return lineCount;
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
