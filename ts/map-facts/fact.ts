/**
 * The grammar of the repository map: the map path rule and a fact's stored text (body, files line, stamp). Pure, no I/O.
 * Provides the shape contract `map-facts` the read, render and write modules rely on.
 */

export const MAP_DIRECTORY = "map";
export const MAX_FACT_CHARS = 800;
const SEGMENT = /^[A-Za-z0-9._-]+$/;
const BLANK_LINE = /\n[ \t]*\n/;
const COMMIT_STAMP = /^\(explored at ([0-9a-f]+)\)\s*$/;
const FILES_LINE_PREFIX = "files: ";
const FILES_SEPARATOR = ", ";

/** A fact's stored text taken apart; `commit` is null without stamp, `files` empty without files line. */
export interface StoredFact {
  body: string;
  files: string[];
  commit: string | null;
}

/** `map/<area>/<subject>` of `path` (`map/` added when missing); null for anything else. */
export function mapPathOrNull(path: string): string | null {
  const trimmed = path.trim().replace(/^\/+/, "");
  const full = trimmed.startsWith(`${MAP_DIRECTORY}/`) ? trimmed : `${MAP_DIRECTORY}/${trimmed}`;
  const segments = full.split("/");
  const isValidSegment = (segment: string) => SEGMENT.test(segment) && segment !== "." && segment !== "..";
  const isValid = segments.length === 3 && segments.every(isValidSegment);
  return isValid ? full : null;
}

/** `map/<area>/<subject>` of `path`; throws for anything else. */
export function mapPath(path: string): string {
  const full = mapPathOrNull(path);
  if (full === null) {
    throw new Error(`map path ${JSON.stringify(path)} must be map/<area>/<subject>, each segment of A-Z a-z 0-9 . _ -`);
  }
  return full;
}

/** Throws unless `body` is one short paragraph: not blank, no blank line, at most MAX_FACT_CHARS characters. */
export function checkFactSize(body: string): void {
  const trimmed = body.trim();
  if (trimmed === "") throw new Error("map_write: text must not be empty");
  const isOneParagraph = !BLANK_LINE.test(trimmed);
  const isShort = trimmed.length <= MAX_FACT_CHARS;
  if (isOneParagraph && isShort) return;
  throw new Error(
    `map_write: a fact is one short paragraph of at most ${MAX_FACT_CHARS} characters, got ${trimmed.length} characters` +
      `${isOneParagraph ? "" : " in several paragraphs"}; split it into several facts and keep what the code does not say`,
  );
}

/** The distinct `files` in their order, each trimmed and without leading `./`. */
export function normalizedFiles(files: readonly string[]): string[] {
  const normalized = files.map((file) => file.trim().replace(/^(\.\/)+/, ""));
  return [...new Set(normalized)];
}

/** The stored text of a fact: `body`, the files line, the stamp of `commit`. */
export function storedFactText(body: string, files: readonly string[], commit: string): string {
  return `${body.trimEnd()}\n${FILES_LINE_PREFIX}${files.join(FILES_SEPARATOR)}\n(explored at ${commit})`;
}

/** The parts of a stored fact text; a text written before files lines has no files. */
export function parseStoredFact(text: string): StoredFact {
  const lines = text.split("\n");
  const commit = COMMIT_STAMP.exec(lines.at(-1) ?? "")?.[1] ?? null;
  if (commit === null) return { body: text, files: [], commit };
  const linesAboveStamp = lines.slice(0, -1);
  const filesLine = linesAboveStamp.at(-1) ?? "";
  if (!filesLine.startsWith(FILES_LINE_PREFIX)) return { body: linesAboveStamp.join("\n"), files: [], commit };
  const files = filesLine.slice(FILES_LINE_PREFIX.length).split(FILES_SEPARATOR).filter((file) => file !== "");
  return { body: linesAboveStamp.slice(0, -1).join("\n"), files, commit };
}
