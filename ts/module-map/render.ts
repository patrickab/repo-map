/** Renders the module map text; pure, no I/O. */

const INDENT_UNIT = "  ";
const SEPARATOR = " — ";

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
