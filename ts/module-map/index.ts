/** Module map entry: the tree, the line of each file and rendering, composed into one read. */
import type { DirectoryPath } from "../types.ts";
import { readModuleLines } from "./module-lines.ts";
import { renderModuleMap, selectDirectoryPaths } from "./render.ts";
import { readTree } from "./tree.ts";

/**
 * Render the module map of a repository as markdown text.
 *
 * - `directories` narrows it to those directories (see selectDirectoryPaths); headers are read only for the files shown
 */
export async function readModuleMap(
  repositoryDir: string,
  options: { directories?: DirectoryPath[] } = {},
): Promise<string> {
  const tree = await readTree(repositoryDir);
  const shownPaths = options.directories === undefined ? tree.paths : selectDirectoryPaths(tree.paths, options.directories);
  const lines = await readModuleLines(repositoryDir, shownPaths);
  return renderModuleMap(shownPaths, lines);
}
