/** Renders the module map text and picks the paths of a narrow map; pure, no I/O. */
import { type DirectoryPath, RepoMapError } from "../types.ts";

const INDENT_UNIT = "  ";
const SEPARATOR = " — ";
const ROOT_DIRECTORY = "";

function renderLine(modulePath: string, line: string | undefined): string {
  const segments = modulePath.split("/");
  const isFolder = modulePath.endsWith("/");
  const folderCountAbove = segments.length - (isFolder ? 2 : 1);
  const lastSegment = segments[segments.length - (isFolder ? 2 : 1)];
  const name = isFolder ? `${lastSegment}/` : lastSegment;
  const describedName = line === undefined ? name : `${name}${SEPARATOR}${line}`;
  return `${INDENT_UNIT.repeat(folderCountAbove)}- ${describedName}\n`;
}

/** One line per path, indented by its folders; a path without line shows its name only. */
export function renderModuleMap(paths: readonly string[], lines: ReadonlyMap<string, string>): string {
  return paths.map((modulePath) => renderLine(modulePath, lines.get(modulePath))).join("");
}

/** The directory a module path sits in: "" for the root. */
function parentDirectory(modulePath: string): DirectoryPath {
  const segments = modulePath.replace(/\/$/, "").split("/");
  return segments.slice(0, -1).join("/");
}

/** The folder paths of `directory` and its ancestors, each with a trailing '/'. */
function folderLinesDownTo(directory: DirectoryPath): string[] {
  if (directory === ROOT_DIRECTORY) return [];
  const segments = directory.split("/");
  return segments.map((_, index) => `${segments.slice(0, index + 1).join("/")}/`);
}

/**
 * The paths of a narrow module map, in the order of `paths`.
 *
 * - Each listed directory with the folder lines of its ancestors, its own files and its child folders
 * - "" names the root; a directory that is not a folder of `paths` throws `no_such_directory`
 */
export function selectDirectoryPaths(paths: readonly string[], directories: readonly DirectoryPath[]): string[] {
  const knownPaths = new Set(paths);
  for (const directory of directories) {
    const isFolderOfTree = directory === ROOT_DIRECTORY || knownPaths.has(`${directory}/`);
    if (!isFolderOfTree) throw new RepoMapError("no_such_directory", `Not a directory of the module map: "${directory}"`);
  }
  const listedDirectories = new Set(directories);
  const folderLines = new Set(directories.flatMap(folderLinesDownTo));
  return paths.filter((modulePath) => folderLines.has(modulePath) || listedDirectories.has(parentDirectory(modulePath)));
}
