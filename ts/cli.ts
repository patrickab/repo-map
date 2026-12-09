#!/usr/bin/env bun
/**
 * ★ The command `repo-map [<repo-path>]`: prints a repository's module map and the stale facts of its map.
 * Consumes readModuleMap, readMap and staleFactsText; provides the CLI of the contract `repo-map-cli`. Reads only.
 */
import { repoStoreName } from "./git.ts";
import { readMap } from "./map-facts/read.ts";
import { staleFactsText } from "./map-facts/render.ts";
import { readModuleMap } from "./module-map/index.ts";

const USAGE = "usage: repo-map [<repo-path>]";
const NO_STALE_LINE = "No fact of the map is stale.";
const EXIT_READ_FAILED = 1;
const EXIT_USAGE = 2;

/** The repository path the arguments name, or null when they are no valid invocation. */
function repositoryPathOf(args: readonly string[]): string | null {
  const hasFlag = args.some((arg) => arg.startsWith("-"));
  if (hasFlag || args.length > 1) return null;
  return args[0] ?? process.cwd();
}

/** The whole stdout text: the module map, then the stale facts or the no-stale line. */
async function commandOutput(repositoryPath: string): Promise<string> {
  const moduleMap = await readModuleMap(repositoryPath);
  const files = await readMap(await repoStoreName(repositoryPath), repositoryPath);
  const staleSection = staleFactsText(files) || NO_STALE_LINE;
  return `${moduleMap}\n${staleSection}\n`;
}

async function main(args: readonly string[]): Promise<void> {
  const repositoryPath = repositoryPathOf(args);
  if (repositoryPath === null) {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = EXIT_USAGE;
    return;
  }
  let output: string;
  try {
    output = await commandOutput(repositoryPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`repo-map: ${message}\n`);
    process.exitCode = EXIT_READ_FAILED;
    return;
  }
  process.stdout.write(output);
}

await main(process.argv.slice(2));
