/**
 * Renders a directory page as compact markdown for agents (tool answers, contexts) and people (the CLI).
 *
 * - Consumes the Page of ts/types.ts; provides `renderPage`; pure, no I/O
 */

import type { Overview, Page, PageChild, PageFile, StaleReason } from "../types.ts";

const ROOT_TITLE = "(repository root)";
const SEPARATOR = " — ";
const HEADER_INDENT = "  ";

const STALE_REASON_WORDS: Record<StaleReason["kind"], string> = {
  file_added: "file added",
  file_removed: "file removed",
  header_changed: "header changed",
  child_added: "directory added",
  child_removed: "directory removed",
  child_overview_replaced: "directory overview replaced",
};

function renderOverview(overview: Overview | null): string {
  if (overview === null) return "## Overview\nNone written yet; a first write names no base.";
  const { version, author, time, stale, text } = overview;
  const versionLine = `Version \`${version}\` by ${author.role} ${author.id} at ${time}`;
  const staleLines = stale.map((reason) => `- ${STALE_REASON_WORDS[reason.kind]}: ${reason.path}`);
  const staleMark = stale.length === 0 ? [] : ["Stale:", ...staleLines];
  return ["## Overview", versionLine, ...staleMark, "", text].join("\n");
}

function renderFile(file: PageFile): string {
  const pathLine = `- ${file.path}`;
  if (file.header === null) return pathLine;
  const headerLines = file.header.split("\n").map((line) => (line === "" ? "" : `${HEADER_INDENT}${line}`));
  return [pathLine, ...headerLines].join("\n");
}

function renderChild(child: PageChild): string {
  const name = `${child.path}/`;
  return child.overviewLine === null ? `- ${name}` : `- ${name}${SEPARATOR}${child.overviewLine}`;
}

/** The page as markdown: title, overview, files with headers, child directories; empty sections left out. */
export function renderPage(page: Page): string {
  const title = `# ${page.directory === "" ? ROOT_TITLE : `${page.directory}/`}`;
  const sections = [title, renderOverview(page.overview)];
  if (page.files.length > 0) sections.push(["## Files", ...page.files.map(renderFile)].join("\n"));
  if (page.children.length > 0) sections.push(["## Directories", ...page.children.map(renderChild)].join("\n"));
  return `${sections.join("\n\n")}\n`;
}
