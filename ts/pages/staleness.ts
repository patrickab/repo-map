/**
 * The single staleness rule of overviews: the baseline of a page and the reasons between two baselines. Pure, no I/O.
 *
 * - Consumes the shapes of ts/types.ts and `Baseline` of ts/pages/overviews.ts
 * - Provides `pageBaseline` and `staleReasons` to ts/pages/page.ts
 * - Staleness is by content only: no commit is stored or compared, so history rewrites of the same content change nothing
 */
import { createHash } from "node:crypto";
import type { DirectoryPath, PageFile, StaleReason } from "../types.ts";
import type { Baseline } from "./overviews.ts";

type StaleKind = StaleReason["kind"];

/** The kinds of a part only in the page, only in the baseline, or in both with another digest. */
interface PartKinds {
  added: StaleKind;
  removed: StaleKind;
  changed: StaleKind;
}

const FILE_KINDS: PartKinds = { added: "file_added", removed: "file_removed", changed: "header_changed" };
const CHILD_KINDS: PartKinds = { added: "child_added", removed: "child_removed", changed: "child_overview_replaced" };

/** The digest of a header or an overview text; null stays null. */
function digest(text: string | null): string | null {
  if (text === null) return null;
  return createHash("sha256").update(text).digest("hex");
}

/** The baseline of a page: its own files with their headers, its children with their latest overview texts. */
export function pageBaseline(files: readonly PageFile[], childOverviewTexts: ReadonlyMap<DirectoryPath, string | null>): Baseline {
  const fileDigests = Object.fromEntries(files.map((file) => [file.path, digest(file.header)]));
  const childDigests = Object.fromEntries([...childOverviewTexts].map(([path, text]) => [path, digest(text)]));
  return { files: fileDigests, children: childDigests };
}

function partDifferences(
  stored: Record<string, string | null>,
  current: Record<string, string | null>,
  kinds: PartKinds,
): StaleReason[] {
  const reasons: StaleReason[] = [];
  for (const path of Object.keys(current)) {
    if (!Object.hasOwn(stored, path)) reasons.push({ kind: kinds.added, path });
    else if (stored[path] !== current[path]) reasons.push({ kind: kinds.changed, path });
  }
  for (const path of Object.keys(stored)) {
    if (!Object.hasOwn(current, path)) reasons.push({ kind: kinds.removed, path });
  }
  return reasons;
}

function byPathThenKind(first: StaleReason, second: StaleReason): number {
  if (first.path !== second.path) return first.path < second.path ? -1 : 1;
  if (first.kind === second.kind) return 0;
  return first.kind < second.kind ? -1 : 1;
}

/** Why an overview written against `stored` is stale for a page whose baseline is `current`; empty = current. */
export function staleReasons(stored: Baseline, current: Baseline): StaleReason[] {
  const reasons = [
    ...partDifferences(stored.files, current.files, FILE_KINDS),
    ...partDifferences(stored.children, current.children, CHILD_KINDS),
  ];
  return reasons.sort(byPathThenKind);
}
