/**
 * The shapes of repo-map's directory pages: data, write request and result, and the error class.
 *
 * - Consumes nothing; provides the types every other module of repo-map imports
 */

/** Repository-relative POSIX path of a directory: "" is the root, else no leading "./", no trailing "/". */
export type DirectoryPath = string;

/** Who wrote a version. Both non-empty, one line. */
export interface Author {
  role: string;
  id: string;
}

/** Opaque version id of an overview; compare only for equality, never parse. */
export type OverviewVersion = string;

/** Why an overview is stale; `path` is repository-relative. */
export type StaleReason =
  | { kind: "file_added" | "file_removed" | "header_changed"; path: string }
  | { kind: "child_added" | "child_removed" | "child_overview_replaced"; path: DirectoryPath };

export interface Overview {
  /** As written, trimmed. */
  text: string;
  version: OverviewVersion;
  /** Of this version. */
  author: Author;
  /** ISO 8601 UTC, of this version. */
  time: string;
  /** Empty = current; order: by path, then kind. */
  stale: StaleReason[];
}

/** Header comment as the page shows it; null when the file has none. */
export interface PageFile {
  path: string;
  header: string | null;
}

/** First line of the child's overview; null when it has none. */
export interface PageChild {
  path: DirectoryPath;
  overviewLine: string | null;
}

export interface Page {
  directory: DirectoryPath;
  /** The tree the page was read at. */
  commit: string;
  /** Null when never written. */
  overview: Overview | null;
  /** Own files only, sorted by path. */
  files: PageFile[];
  /** Direct child directories, sorted by path. */
  children: PageChild[];
}

/** Root: memory-store root, passed through. */
export interface StoreOptions {
  store: string;
  root?: string;
}

export interface OverviewWrite extends StoreOptions {
  repositoryDir: string;
  directory: DirectoryPath;
  /** The version read; null = none existed. */
  base: OverviewVersion | null;
  author: Author;
  /** Omitted = confirm the current text. */
  text?: string;
  /** Tree the write is checked against; default HEAD. */
  commit?: string;
}

export type WriteResult =
  /** The new version, stale: []. */
  | { ok: true; overview: Overview }
  /** Base is not the latest; nothing written. */
  | { ok: false; reason: "stale_base"; current: Overview };

export type RepoMapErrorCode = "no_such_directory" | "no_overview" | "invalid_text" | "invalid_author";

export class RepoMapError extends Error {
  constructor(
    public code: RepoMapErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RepoMapError";
  }
}
