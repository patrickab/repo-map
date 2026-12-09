/**
 * The stored versions of overviews: one add-only memory-store Log per repository store, a version per added item.
 *
 * - Consumes memory-store (`Log`, `withLock`, `createMemoryStore`) and the shapes of ts/types.ts; knows nothing of git
 * - Provides `latestOverviews` and `appendOverview` to ts/pages/page.ts and ts/pages/staleness.ts
 */
import { join } from "node:path";
import { Log, createMemoryStore, defaultRoot, line, record, text, withLock, type Item } from "memory-store";
import { RepoMapError, type Author, type DirectoryPath, type OverviewVersion, type StoreOptions } from "../types.ts";

/** What an overview was written against: each part of its directory with a digest of that part's description. */
export interface Baseline {
  /** Own file path -> digest of its header comment; null without header. */
  files: Record<string, string | null>;
  /** Child directory path -> digest of its overview text; null without overview. */
  children: Record<DirectoryPath, string | null>;
}

export interface StoredOverview {
  directory: DirectoryPath;
  version: OverviewVersion;
  text: string;
  /** Of this version. */
  author: Author;
  /** ISO 8601 UTC, of this version. */
  time: string;
  baseline: Baseline;
}

export interface OverviewAppend {
  directory: DirectoryPath;
  /** The version the writer read; null = none existed. */
  base: OverviewVersion | null;
  author: Author;
  /** Omitted = keep the latest version's text. */
  text?: string;
  baseline: Baseline;
}

export type AppendResult = { ok: true; stored: StoredOverview } | { ok: false; current: StoredOverview };

const LOG_FILE = "overviews.jsonl";
/** Log locks `overviews.lock` privately inside `add`; the compare-and-append needs a lock of its own. */
const APPEND_LOCK_FILE = "overviews-append.lock";
const APPEND_LOCK_WAIT_MS = 30_000;

const overviewVersion = record("overview", {
  describe: "One version of the overview of a directory",
  fields: {
    directory: line(),
    text: text(),
    author_role: line(),
    author_id: line(),
    /** The Baseline as JSON. */
    baseline: text(),
  },
});

type OverviewItem = Item<typeof overviewVersion.fields>;

/** Tails of the appends running in this process, by lock path: the file lock alone does not order them. */
const appendQueues = new Map<string, Promise<unknown>>();

const storeDirectory = (options: StoreOptions): string => join(options.root ?? defaultRoot(), options.store);

const overviewLog = (options: StoreOptions): Log<typeof overviewVersion.fields> =>
  new Log(overviewVersion, join(storeDirectory(options), LOG_FILE), {});

function storedOverview(item: OverviewItem): StoredOverview {
  return {
    directory: item.directory,
    version: item.id,
    text: item.text,
    author: { role: item.author_role, id: item.author_id },
    time: item.at,
    baseline: JSON.parse(item.baseline) as Baseline,
  };
}

/** The latest version of every directory that has one; empty when the store or its log does not exist. */
export async function latestOverviews(options: StoreOptions): Promise<Map<DirectoryPath, StoredOverview>> {
  const items = await overviewLog(options).state();
  const itemsBySeq = items.sort((first, second) => first.seq - second.seq);
  const latest = new Map<DirectoryPath, StoredOverview>();
  for (const item of itemsBySeq) latest.set(item.directory, storedOverview(item));
  return latest;
}

/** Appends a version when `base` is the directory's latest version, else answers that latest version and writes nothing. */
export async function appendOverview(options: StoreOptions, next: OverviewAppend): Promise<AppendResult> {
  await createMemoryStore(options.store, [], { root: options.root });
  const lockPath = join(storeDirectory(options), APPEND_LOCK_FILE);
  const compareAndAppend = () => withLock(lockPath, `overviews of ${options.store} are busy`, APPEND_LOCK_WAIT_MS, () => appendLocked(options, next));
  const previous = appendQueues.get(lockPath) ?? Promise.resolve();
  const run = previous.then(compareAndAppend);
  appendQueues.set(lockPath, run.catch(() => undefined));
  return run;
}

/** Holding the append lock: compare `base` with the latest version, then add. */
async function appendLocked(options: StoreOptions, next: OverviewAppend): Promise<AppendResult> {
  const current = (await latestOverviews(options)).get(next.directory);
  const isFirstWithoutText = current === undefined && next.text === undefined;
  const isBaseWithoutVersion = current === undefined && next.base !== null;
  if (isFirstWithoutText || isBaseWithoutVersion) {
    throw new RepoMapError("no_overview", `directory "${next.directory}" has no overview to ${isFirstWithoutText ? "confirm" : `base on (base ${next.base})`}`);
  }
  if (current !== undefined && current.version !== next.base) return { ok: false, current };

  const item = await overviewLog(options).add(
    {
      directory: next.directory,
      text: next.text ?? (current as StoredOverview).text,
      author_role: next.author.role,
      author_id: next.author.id,
      baseline: JSON.stringify(next.baseline),
    },
    `${next.author.role}:${next.author.id}`,
  );
  return { ok: true, stored: storedOverview(item) };
}
