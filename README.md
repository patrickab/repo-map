# repo-map

The module map (tree of tracked paths with one line each) and the map facts of a repository, with staleness, on the memory-store library.

## Install

- memory-store is a `git+file:///home/noob/git/memory-store` dependency pinned to a commit in `bun.lock`; `bun update memory-store` moves the pin
- `bun install`
- `bun test` runs the tests, `bun run types` the type check
- Library: `import { ... } from "repo-map"`
- Command: `bun ts/cli.ts [<repo-path>]` from a checkout, `repo-map [<repo-path>]` as an installed dependency

## Where things are stored

- Store of a repository: `<MEMORY_STORE_ROOT or ~/.pi/memory_store>/<name of the primary checkout's directory>` (`repoStoreName(dir)`, also from a linked worktree)
- Map facts: memories `map/<area>/<subject>`, one subject per file

## Module map

Derived at every read, nothing is stored.

- Tree: every tracked file (the git index) and every folder above one
  - Tests are left out: files named `*.test.*`, `*.spec.*`, `*_test.*` or `test_*.py`, and anything under a folder named `test`, `tests` or `__tests__`
  - `.repomapignore` in the repository root, gitignore syntax, excludes files; a folder with no file left is excluded too
- Path form: relative to the root, `/` separated; a folder ends in `/` (`ts/`, `ts/module-map/`), a file does not (`ts/git.ts`)
- Line of a file: the first non-empty line of the comment at its top (after a shebang and blank lines), cut to 120 characters, read from disk
  - By extension: `//` and `/* */` (ts, js, go, rs, java, c, css, ...), `#` (py, sh, yaml, toml, nix, ... and files without extension), `"""` or `'''` docstrings (py), `<!-- -->` (md, html, xml), `--` (sql, lua); any other extension has no line
  - A file without line and every folder show their name only; mark an entry point with `★` in its header

```ts
import { readModuleMap } from "repo-map";

const text = await readModuleMap(dir);               // rendered markdown
```

Rendered text:

```
- README.md
- ts/
  - git.ts — ★ The git helpers of repo-map: the only place that starts a git process.
  - module-map/
    - tree.ts — The tree of the module map: every tracked file and its folders, minus test files and what .repomapig…
```

## Map facts

```ts
import { repoStoreName, headCommit, mapWrite, readMap, mapListing, mapFactsOf, staleFacts, mapRetire } from "repo-map";

const store = await repoStoreName(dir);
const commit = await headCommit(dir);
const { id } = await mapWrite({ store, repositoryDir: dir, commit, path: "map/repo/git-helpers", files: ["ts/git.ts"],
  description: "ts/git.ts: the git helpers", text: "runGit is the only spawn of git; only isCommitKnown swallows a failure" });
const files = await readMap(store, dir);             // or { paths: ["map/repo/git-helpers"] }
console.log(mapListing(files));                      // one line per file, oldest change first
console.log(await mapFactsOf(store, dir, ["map/repo/git-helpers"])); // files whole, stale facts marked
const stale = staleFacts(files);                     // [{ path, id, text, reason }]
await mapRetire(store, "map/repo/git-helpers", id);  // without id: every fact of the file
```

Stored text of a fact (written by `mapWrite` only):

```
<body>
files: <path>, <path>, ...
(explored at <hex sha>)
```

Write rules (a refused write throws a `map_write:` error and leaves the store untouched):
- A new file needs `description`: its subject, one line
- `text` is the body: one short paragraph, no blank line, at most 800 characters
- `files` names at least one repository file the fact is about, each a file in the tree of `commit`; trimmed, `./` dropped, duplicates dropped

A fact is stale when it has no stamp, lists no files (a fact written before files lines), its commit is unknown to the repository, or one of its files changed, moved or went since that commit. `MapFact.text` is the body only.

## Command line

`repo-map [<repo-path>]` (`<repo-path>`: any directory inside a git worktree, default the current directory; no flags)

- Prints the module map, a blank line, then the stale facts of the map in the form of `mapFactsOf` (`staleFactsText`), or `No fact of the map is stale.` when none is
- Exit codes:
  - 0: printed, nothing on stderr
  - 1: reading failed (no git repository, no commit, unreadable map): `repo-map: <message>` on stderr, nothing on stdout
  - 2: usage error (any flag, more than one path): the usage line on stderr, nothing read
- Reads only: no git write, no store write; the store root is memory-store's own (`MEMORY_STORE_ROOT`, else `~/.pi/memory_store`)
