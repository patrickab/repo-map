/**
 * The page of a directory at a commit and the writing of its overview: `readPage` and `writeOverview`.
 *
 * - Consumes the commit readers of ts/module-map (`readTreeAt`, `readHeadersAt`), `headCommit` of ts/git.ts,
 *   the stored versions of ts/pages/overviews.ts and the staleness rule of ts/pages/staleness.ts
 * - Provides the operations `readPage` and `writeOverview` of the contract repo-map-pages
 * - Reads the tree of a commit, never the working tree; a read creates nothing in the store
 */
import { headCommit } from "../git.ts";
import { readHeadersAt } from "../module-map/module-lines.ts";
import { readTreeAt } from "../module-map/tree.ts";
import {
  RepoMapError,
  type Author,
  type DirectoryPath,
  type Overview,
  type OverviewWrite,
  type Page,
  type PageFile,
  type StoreOptions,
  type WriteResult,
} from "../types.ts";
import { appendOverview, latestOverviews, type Baseline, type StoredOverview } from "./overviews.ts";
import { pageBaseline, staleReasons } from "./staleness.ts";

const MAX_TEXT_CHARACTERS = 4_000;
const ROOT_DIRECTORY = "";

/** A directory of the tree of a commit: its own files with headers and its child directories. */
interface DirectoryAt {
  directory: DirectoryPath;
  commit: string;
  files: PageFile[];
  childPaths: DirectoryPath[];
}

/** The directory a tree path sits in; a folder path ends in '/'. */
function parentOf(path: string): DirectoryPath {
  const segments = path.replace(/\/$/, "").split("/");
  return segments.slice(0, -1).join("/");
}

async function readDirectoryAt(repositoryDir: string, directory: DirectoryPath, commit: string): Promise<DirectoryAt> {
  const tree = await readTreeAt(repositoryDir, commit);
  const isDirectoryOfTree = directory === ROOT_DIRECTORY || tree.paths.includes(`${directory}/`);
  if (!isDirectoryOfTree) {
    throw new RepoMapError("no_such_directory", `"${directory}" is no directory of the module tree at ${commit}`);
  }
  const ownPaths = tree.paths.filter((path) => parentOf(path) === directory);
  const ownFiles = ownPaths.filter((path) => !path.endsWith("/"));
  const childPaths = ownPaths.filter((path) => path.endsWith("/")).map((path) => path.slice(0, -1));
  const headers = await readHeadersAt(repositoryDir, commit, ownFiles);
  const files = ownFiles.map((path) => ({ path, header: headers.get(path) ?? null }));
  return { directory, commit, files, childPaths };
}

/** The baseline of `directoryAt` with the latest overviews of its children. */
function baselineOf(directoryAt: DirectoryAt, overviews: Map<DirectoryPath, StoredOverview>): Baseline {
  const childOverviewTexts = new Map(directoryAt.childPaths.map((path) => [path, overviews.get(path)?.text ?? null]));
  return pageBaseline(directoryAt.files, childOverviewTexts);
}

function overviewOf(stored: StoredOverview, pageBaselineNow: Baseline): Overview {
  return {
    text: stored.text,
    version: stored.version,
    author: stored.author,
    time: stored.time,
    stale: staleReasons(stored.baseline, pageBaselineNow),
  };
}

function firstLine(text: string): string {
  return text.split("\n")[0] as string;
}

/** The page of `directory` at `options.commit` (default HEAD) with its overview and stale reasons. */
export async function readPage(
  repositoryDir: string,
  directory: DirectoryPath,
  options: StoreOptions & { commit?: string },
): Promise<Page> {
  const commit = options.commit ?? (await headCommit(repositoryDir));
  const [directoryAt, overviews] = await Promise.all([
    readDirectoryAt(repositoryDir, directory, commit),
    latestOverviews(options),
  ]);
  const stored = overviews.get(directory);
  const children = directoryAt.childPaths.map((path) => {
    const childText = overviews.get(path)?.text;
    return { path, overviewLine: childText === undefined ? null : firstLine(childText) };
  });
  return {
    directory,
    commit,
    overview: stored === undefined ? null : overviewOf(stored, baselineOf(directoryAt, overviews)),
    files: directoryAt.files,
    children,
  };
}

function isOneLine(value: string): boolean {
  const trimmed = value.trim();
  return trimmed !== "" && !/[\r\n]/.test(trimmed);
}

function checkAuthor(author: Author): void {
  if (isOneLine(author.role) && isOneLine(author.id)) return;
  throw new RepoMapError("invalid_author", `author role and id must each be one non-empty line, got ${JSON.stringify(author)}`);
}

/** The trimmed text; throws when it is empty or over the limit. */
function checkedText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "") throw new RepoMapError("invalid_text", "overview text is empty");
  if (trimmed.length > MAX_TEXT_CHARACTERS) {
    throw new RepoMapError("invalid_text", `overview text has ${trimmed.length} characters, the limit is ${MAX_TEXT_CHARACTERS}`);
  }
  return trimmed;
}

/** Store a new version of the overview of `write.directory` when `write.base` is its latest; omitted text confirms. */
export async function writeOverview(write: OverviewWrite): Promise<WriteResult> {
  checkAuthor(write.author);
  const text = write.text === undefined ? undefined : checkedText(write.text);
  const commit = write.commit ?? (await headCommit(write.repositoryDir));
  const directoryAt = await readDirectoryAt(write.repositoryDir, write.directory, commit);
  const options: StoreOptions = { store: write.store, root: write.root };
  const baseline = baselineOf(directoryAt, await latestOverviews(options));

  const result = await appendOverview(options, {
    directory: write.directory,
    base: write.base,
    author: write.author,
    text,
    baseline,
  });
  if (!result.ok) return { ok: false, reason: "stale_base", current: overviewOf(result.current, baseline) };
  return { ok: true, overview: overviewOf(result.stored, baseline) };
}
