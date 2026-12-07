/** Renders the module map text and holds the prompt that asks for descriptions; pure, no I/O. */

export const DESCRIPTION_PROMPT =
  "For each path below, write one line: what this file or folder is responsible for, as a reader deciding whether to open it needs it. Name the concern, not the implementation. Start with a noun or a verb. Mark the entry points of the program or subsystem with ★. Mention persisted state when the file owns it. No line over 100 characters. For a folder, describe what its files share. Do not repeat the path name. Check each line against the file before writing it.";

const INDENT_UNIT = "  ";
const SEPARATOR = " — ";
const MISSING_DESCRIPTION = "?";

function renderLine(modulePath: string, description: { line: string } | undefined): string {
  const segments = modulePath.split("/");
  const isFolder = modulePath.endsWith("/");
  const folderCountAbove = segments.length - (isFolder ? 2 : 1);
  const lastSegment = segments[segments.length - (isFolder ? 2 : 1)];
  const name = isFolder ? `${lastSegment}/` : lastSegment;
  const line = description?.line ?? MISSING_DESCRIPTION;
  return `${INDENT_UNIT.repeat(folderCountAbove)}- ${name}${SEPARATOR}${line}\n`;
}

export function renderModuleMap(
  paths: readonly string[],
  descriptions: ReadonlyMap<string, { line: string }>,
): string {
  return paths.map((modulePath) => renderLine(modulePath, descriptions.get(modulePath))).join("");
}
