/**
 * Stale entries of the module map: paths without a description, descriptions that left the tree,
 * folders whose direct children changed and files with many changed lines.
 *
 * - Consumes readTree, readDescriptions and the git helpers of ts/git.ts
 * - Provides staleEntries and its types
 */
import { changedFilesSince, changedLineCount, isCommitKnown, repositoryRoot, trackedFilesAt } from "../git.ts";
import { type Description, readDescriptions } from "./descriptions.ts";
import { type ModuleTree, readTree } from "./tree.ts";

export type StaleReason = "missing" | "gone" | "changed";

export interface StaleEntry {
  path: string;
  reason: StaleReason;
}

export const DEFAULT_CHANGED_LINE_THRESHOLD = 50;

export interface StalenessOptions {
  changedLineThreshold?: number;
}

const isFolder = (path: string): boolean => path.endsWith("/");

/** Direct children of `folder` among `files`: files directly in it and its top subfolders (with '/'). */
export function directChildren(folder: string, files: readonly string[]): Set<string> {
  const children = new Set<string>();
  for (const file of files) {
    if (!file.startsWith(folder)) continue;
    const rest = file.slice(folder.length);
    const slashIndex = rest.indexOf("/");
    children.add(slashIndex === -1 ? file : folder + rest.slice(0, slashIndex + 1));
  }
  return children;
}

function haveSameMembers(first: Set<string>, second: Set<string>): boolean {
  return first.size === second.size && [...first].every((member) => second.has(member));
}

/** Git facts of one stored commit, each fetched at most once and only when asked. */
class CommitFacts {
  private known?: Promise<boolean>;
  private changedFiles?: Promise<Set<string>>;
  private files?: Promise<string[]>;

  constructor(
    private readonly root: string,
    private readonly commit: string,
  ) {}

  isKnown(): Promise<boolean> {
    this.known ??= isCommitKnown(this.root, this.commit);
    return this.known;
  }

  changedFilesSinceCommit(): Promise<Set<string>> {
    this.changedFiles ??= changedFilesSince(this.root, this.commit);
    return this.changedFiles;
  }

  filesAtCommit(): Promise<string[]> {
    this.files ??= trackedFilesAt(this.root, this.commit);
    return this.files;
  }
}

interface StalenessContext {
  root: string;
  tree: ModuleTree;
  pathsNow: Set<string>;
  excludedNow: Set<string>;
  filesNow: string[];
  changedLineThreshold: number;
  factsOf: (commit: string) => CommitFacts;
}

async function isFolderChanged(context: StalenessContext, folder: string, facts: CommitFacts): Promise<boolean> {
  const filesAtCommit = await facts.filesAtCommit();
  const includedFilesAtCommit = filesAtCommit.filter((file) => !context.excludedNow.has(file));
  const childrenThen = directChildren(folder, includedFilesAtCommit);
  const childrenNow = directChildren(folder, context.filesNow);
  return !haveSameMembers(childrenThen, childrenNow);
}

async function isFileChanged(context: StalenessContext, file: string, commit: string, facts: CommitFacts): Promise<boolean> {
  const changedFiles = await facts.changedFilesSinceCommit();
  if (!changedFiles.has(file)) return false;
  const changedLines = await changedLineCount(context.root, file, commit);
  return changedLines > context.changedLineThreshold;
}

/** The reason one description is stale, or undefined when it is current. */
async function reasonOfDescription(context: StalenessContext, description: Description): Promise<StaleReason | undefined> {
  const { path, commit } = description;
  if (context.excludedNow.has(path)) return undefined;
  if (!context.pathsNow.has(path)) return "gone";
  const facts = context.factsOf(commit);
  if (!(await facts.isKnown())) return "changed";
  const isChanged = isFolder(path)
    ? await isFolderChanged(context, path, facts)
    : await isFileChanged(context, path, commit, facts);
  return isChanged ? "changed" : undefined;
}

export async function staleEntries(repositoryDir: string, options: StalenessOptions = {}): Promise<StaleEntry[]> {
  const root = await repositoryRoot(repositoryDir);
  const tree = await readTree(root);
  const descriptions = await readDescriptions(root);

  const factsByCommit = new Map<string, CommitFacts>();
  const context: StalenessContext = {
    root,
    tree,
    pathsNow: new Set(tree.paths),
    excludedNow: new Set(tree.excluded),
    filesNow: tree.paths.filter((path) => !isFolder(path)),
    changedLineThreshold: options.changedLineThreshold ?? DEFAULT_CHANGED_LINE_THRESHOLD,
    factsOf: (commit) => {
      let facts = factsByCommit.get(commit);
      if (!facts) factsByCommit.set(commit, (facts = new CommitFacts(root, commit)));
      return facts;
    },
  };

  const missingEntries: StaleEntry[] = tree.paths
    .filter((path) => !descriptions.has(path))
    .map((path) => ({ path, reason: "missing" }));

  const describedEntries: StaleEntry[] = [];
  for (const description of descriptions.values()) {
    const reason = await reasonOfDescription(context, description);
    if (reason) describedEntries.push({ path: description.path, reason });
  }

  const entries = [...missingEntries, ...describedEntries];
  return entries.sort((first, second) => (first.path < second.path ? -1 : first.path > second.path ? 1 : 0));
}
