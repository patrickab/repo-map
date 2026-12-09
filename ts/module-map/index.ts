/** Module map entry: the tree, the line of each file and rendering, composed into one read. */
import { readModuleLines } from "./module-lines.ts";
import { renderModuleMap } from "./render.ts";
import { readTree } from "./tree.ts";

/** Render the module map of a repository as markdown text. */
export async function readModuleMap(repositoryDir: string): Promise<string> {
  const tree = await readTree(repositoryDir);
  const lines = await readModuleLines(repositoryDir, tree.paths);
  return renderModuleMap(tree.paths, lines);
}
