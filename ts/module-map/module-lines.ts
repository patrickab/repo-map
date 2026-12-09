/**
 * The line of each file of the module map: the first line of its header comment.
 *
 * - headerLine is pure; readModuleLines reads the files on disk
 * - A file without a known comment syntax, or without a comment at its top, has no line; a folder never has one
 */
import { join } from "node:path";
import { repositoryRoot } from "../git.ts";

// A header comment cut off by this limit has no closing mark and counts as none.
const HEADER_READ_BYTES = 16_384;
const MAX_LINE_CHARS = 120;
const ELLIPSIS = "…";
const MISSING_FILE_CODES = new Set(["ENOENT", "EISDIR", "ENOTDIR"]);
const LEADING_STAR = /^\*(?!\/)\s*/;

interface BlockMarks {
  open: string;
  close: string;
}

interface CommentSyntax {
  lineMarker?: string;
  blocks: BlockMarks[];
}

const C_STYLE: CommentSyntax = { lineMarker: "//", blocks: [{ open: "/*", close: "*/" }] };
const HASH: CommentSyntax = { lineMarker: "#", blocks: [] };
const PYTHON: CommentSyntax = {
  lineMarker: "#",
  blocks: [
    { open: '"""', close: '"""' },
    { open: "'''", close: "'''" },
  ],
};
const MARKUP: CommentSyntax = { blocks: [{ open: "<!--", close: "-->" }] };
const DOUBLE_DASH: CommentSyntax = { lineMarker: "--", blocks: [] };

const C_STYLE_EXTENSIONS = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "go", "rs", "java", "kt", "c", "h", "cc", "cpp", "hpp"];
const MORE_C_STYLE_EXTENSIONS = ["cs", "swift", "css", "scss"];
const HASH_EXTENSIONS = ["sh", "bash", "zsh", "rb", "yaml", "yml", "toml", "nix", "service", "timer"];
const SYNTAX_BY_EXTENSION = new Map<string, CommentSyntax>([
  ...[...C_STYLE_EXTENSIONS, ...MORE_C_STYLE_EXTENSIONS].map((extension) => [extension, C_STYLE] as const),
  ...HASH_EXTENSIONS.map((extension) => [extension, HASH] as const),
  ...["md", "html", "xml"].map((extension) => [extension, MARKUP] as const),
  ...["sql", "lua"].map((extension) => [extension, DOUBLE_DASH] as const),
  ["py", PYTHON],
]);

/** The comment syntax of `filePath` by its extension; a file without extension (Makefile, .gitignore) takes `#`. */
function commentSyntaxOf(filePath: string): CommentSyntax | undefined {
  const fileName = filePath.slice(filePath.lastIndexOf("/") + 1);
  const dotIndex = fileName.lastIndexOf(".");
  const hasExtension = dotIndex > 0;
  if (!hasExtension) return HASH;
  return SYNTAX_BY_EXTENSION.get(fileName.slice(dotIndex + 1));
}

/** `content` from its first non-blank line on, without byte order mark, carriage returns and shebang line. */
function withoutPreamble(content: string): string {
  const lines = content.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").split("\n");
  if (lines[0]?.startsWith("#!")) lines.shift();
  return lines.join("\n").trimStart();
}

/** The lines inside the block comment `text` starts with; undefined without one. */
function blockCommentLines(text: string, blocks: readonly BlockMarks[]): string[] | undefined {
  const block = blocks.find(({ open }) => text.startsWith(open));
  if (block === undefined) return undefined;
  const closeIndex = text.indexOf(block.close, block.open.length);
  if (closeIndex === -1) return undefined;
  return text.slice(block.open.length, closeIndex).split("\n");
}

/** The run of line comments `text` starts with, markers removed; undefined without one. */
function lineCommentLines(text: string, marker: string | undefined): string[] | undefined {
  if (marker === undefined) return undefined;
  const commentLines: string[] = [];
  for (const line of text.split("\n")) {
    let rest = line.trimStart();
    if (!rest.startsWith(marker)) break;
    while (rest.startsWith(marker)) rest = rest.slice(marker.length);
    commentLines.push(rest);
  }
  return commentLines.length === 0 ? undefined : commentLines;
}

/** `line` cut to MAX_LINE_CHARS characters, the cut marked with an ellipsis. */
function shortened(line: string): string {
  if (line.length <= MAX_LINE_CHARS) return line;
  return `${line.slice(0, MAX_LINE_CHARS - ELLIPSIS.length).trimEnd()}${ELLIPSIS}`;
}

/** The first non-empty line of the comment at the top of the file `filePath` with `content`. */
export function headerLine(filePath: string, content: string): string | undefined {
  const syntax = commentSyntaxOf(filePath);
  if (syntax === undefined) return undefined;
  const top = withoutPreamble(content);
  const commentLines = blockCommentLines(top, syntax.blocks) ?? lineCommentLines(top, syntax.lineMarker) ?? [];
  const textLines = commentLines.map((line) => line.trim().replace(LEADING_STAR, "").trim());
  const firstLine = textLines.find((line) => line !== "");
  return firstLine === undefined ? undefined : shortened(firstLine);
}

/** The first bytes of `file` as text; undefined when it is missing on disk. */
async function readFileHead(file: string): Promise<string | undefined> {
  try {
    return await Bun.file(file).slice(0, HEADER_READ_BYTES).text();
  } catch (error) {
    const isMissing = MISSING_FILE_CODES.has((error as NodeJS.ErrnoException).code ?? "");
    if (isMissing) return undefined;
    throw error;
  }
}

/** The line of every root-relative file among `paths` that has one, read from disk. */
export async function readModuleLines(repositoryDir: string, paths: readonly string[]): Promise<Map<string, string>> {
  const root = await repositoryRoot(repositoryDir);
  const files = paths.filter((path) => !path.endsWith("/") && commentSyntaxOf(path) !== undefined);
  const lines = new Map<string, string>();
  // One file after the other: a large tree must not open every file at once.
  for (const file of files) {
    const content = await readFileHead(join(root, file));
    const line = content === undefined ? undefined : headerLine(file, content);
    if (line !== undefined) lines.set(file, line);
  }
  return lines;
}
