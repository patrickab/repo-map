/**
 * The git helpers of repo-map: the only place that starts a git process.
 *
 * - Every helper reads only and throws on a failing git call, except isCommitKnown
 * - Commit-based helpers speak in paths relative to the repository root
 */
import { basename, dirname } from "node:path";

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
  return splitNul(await runGit(repositoryDir, ["ls-tree", "-r", "--full-tree", "--name-only", "-z", commit]));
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
