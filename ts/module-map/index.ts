/** Module map entry: tree, descriptions, staleness and rendering, plus the composed read. */
import { readDescriptions } from "./descriptions.ts";
import { renderModuleMap } from "./render.ts";
import { readTree } from "./tree.ts";

export { readTree, type ModuleTree } from "./tree.ts";
export {
  descriptionRecord,
  descriptionLog,
  descriptionsOf,
  readDescriptions,
  writeDescriptions,
  removeDescriptions,
  type Description,
  type DescriptionLine,
} from "./descriptions.ts";
export {
  staleEntries,
  DEFAULT_CHANGED_LINE_THRESHOLD,
  type StaleEntry,
  type StaleReason,
  type StalenessOptions,
} from "./staleness.ts";
export { renderModuleMap, DESCRIPTION_PROMPT } from "./render.ts";

/** Render the module map of a repository as markdown text. */
export async function readModuleMap(repositoryDir: string): Promise<string> {
  const tree = await readTree(repositoryDir);
  const descriptions = await readDescriptions(repositoryDir);
  return renderModuleMap(tree.paths, descriptions);
}
