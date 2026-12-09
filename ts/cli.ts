#!/usr/bin/env bun
/**
 * ★ The command `repo-map [<repo-path>] [<directory>]`: prints the page of a directory (default the root) of a repository.
 * Consumes readPage and renderPage with the store of repoStoreName; provides the CLI of the contract `repo-map-pages`. Reads only.
 */
import { repoStoreName } from "./git.ts";
import { readPage } from "./pages/page.ts";
import { renderPage } from "./pages/render.ts";
import type { DirectoryPath } from "./types.ts";

const USAGE = "usage: repo-map [<repo-path>] [<directory>]";
const ROOT_DIRECTORY: DirectoryPath = "";
const MAX_ARGUMENTS = 2;
const EXIT_READ_FAILED = 1;
const EXIT_USAGE = 2;

interface Invocation {
  repositoryPath: string;
  directory: DirectoryPath;
}

/** The repository and directory the arguments name, or null when they are no valid invocation. */
function invocationOf(args: readonly string[]): Invocation | null {
  const hasFlag = args.some((arg) => arg.startsWith("-"));
  if (hasFlag || args.length > MAX_ARGUMENTS) return null;
  const [repositoryPath = process.cwd(), directory = ROOT_DIRECTORY] = args;
  return { repositoryPath, directory };
}

/** The whole stdout text: the rendered page of the directory. */
async function commandOutput({ repositoryPath, directory }: Invocation): Promise<string> {
  const store = await repoStoreName(repositoryPath);
  const page = await readPage(repositoryPath, directory, { store });
  return renderPage(page);
}

async function main(args: readonly string[]): Promise<void> {
  const invocation = invocationOf(args);
  if (invocation === null) {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = EXIT_USAGE;
    return;
  }
  let output: string;
  try {
    output = await commandOutput(invocation);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`repo-map: ${message}\n`);
    process.exitCode = EXIT_READ_FAILED;
    return;
  }
  process.stdout.write(output);
}

await main(process.argv.slice(2));
