# repo-map

A memory-store plugin: the module map (tree of tracked paths with one line each) and the map facts of a repository, with staleness and rendering.

## Install

- memory-store is a `bun link` dependency: run `bun link` once in `~/git/memory-store`
- `bun install`
- `bun test` runs the tests, `bun run types` the type check
- Library: `import { ... } from "repo-map"`; plugin module: `repo-map/plugin` (`ts/plugin.ts`)

## Where things are stored

- Store of a repository: `<MEMORY_STORE_ROOT or ~/.pi/memory_store>/<name of the primary checkout's directory>` (`repoStoreName(dir)`, also from a linked worktree)
- Descriptions of the module map: the store's log `module-map` (`module-map.jsonl`)
- Map facts: memories `map/<area>/<subject>`, one subject per file

## Module map

- Tree: every tracked file (the git index) and every folder above one
  - `.docs/` is always excluded (the factory renders the map there, so listing it would make each render stale)
  - `.repomapignore` in the repository root, gitignore syntax, excludes files; a folder with no file left is excluded too
- Path form: relative to the root, `/` separated; a folder ends in `/` (`ts/`, `ts/module-map/`), a file does not (`ts/git.ts`)

```ts
import { readTree, writeDescriptions, readModuleMap, staleEntries, removeDescriptions } from "repo-map";

const tree = await readTree(dir);                    // { paths, excluded }, sorted
await writeDescriptions(dir, [{ path: "ts/git.ts", line: "★ Git helpers" }], "agent-name");
const text = await readModuleMap(dir);               // rendered markdown
const stale = await staleEntries(dir, { changedLineThreshold: 50 }); // [{ path, reason }]
await removeDescriptions(dir, ["old/file.ts"], "agent-name");
```

Rendered text (a path without description shows `?`):

```
- README.md — How to install and use repo-map
- ts/ — ?
  - git.ts — ★ Git helpers, the only place that starts git
  - module-map/ — Module map: tree, descriptions, staleness
    - tree.ts — ?
```

Stale reasons (excluded paths are never stale):
- `missing`: a tree path has no description
- `gone`: a described path is no longer in the tree
- `changed`: the description's commit is unknown; a folder's direct children changed since it; a file has more than `DEFAULT_CHANGED_LINE_THRESHOLD` (50) added plus deleted lines since it

`DESCRIPTION_PROMPT` is the instruction text to give an agent that writes description lines.

## Map facts

```ts
import { repoStoreName, headCommit, mapWrite, readMap, renderMap, mapListing, mapRetire, mapMove } from "repo-map";

const store = await repoStoreName(dir);
const commit = await headCommit(dir);
await mapWrite({ store, commit, path: "map/repo/git-helpers",
  description: "ts/git.ts: the git helpers", text: "runGit is the only spawn of git (ts/git.ts:12)" });
const files = await readMap(store, dir);             // or { paths: ["map/repo/git-helpers"] }
console.log(mapListing(files), renderMap(files));
await mapRetire(store, "map/repo/git-helpers", factId); // without id: every fact of the file
await mapMove(store, "map/repo/old", "map/repo/new");
```

Write rules (a refused write throws and leaves the store untouched):
- A new file needs `description`: its subject, one line
- Every fact cites at least one `file:line`
- The stamp `(explored at <commit>)` is added by repo-map: pass the text without it, and `commit`

A fact is stale when it has no stamp, its commit is unknown to the repository, or a file it cites changed since that commit.

## memory-store plugin

Run inside the repository:

```sh
memory-store render <store> <target dir> --plugin <path to repo-map>/ts/plugin.ts
memory-store stale <store> --plugin <path to repo-map>/ts/plugin.ts
```

- `render` writes `module-map.md` and `map/<area>/<subject>.md`, only files that changed; throws when `<store>` is not the repository's store
- `repoMapPlugin(directory)`: the plugin for a caller of `renderMemoryStore`; create a new object per pass (it keeps one staleness snapshot)
- `staleOfRepository(directory)`: the whole staleness, `{ moduleMap: StaleEntry[], mapFacts: StaleFact[] }`

Limits:
- `memory-store stale` reports only described paths that are `gone` or `changed`; missing paths and stale map facts come only from `staleOfRepository`
- `stale` reads the store under the default root only: `memory-store --root <other dir> stale` is not supported (`render` is)
- Both commands fail with `memory_store_missing` until the store exists; the first `writeDescriptions` or `mapWrite` creates it
