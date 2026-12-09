# repo-map

The directory pages of a repository (overview with versions and staleness, own files with their header comments, child directories) and its module map, on the memory-store library.

## Install

- memory-store is a `git+file:///home/noob/git/memory-store` dependency pinned to a commit in `bun.lock`; `bun update memory-store` moves the pin
- `bun install`
- `bun test` runs the tests, `bun run types` the type check
- Library: `import { ... } from "repo-map"`
- Command: `bun ts/cli.ts [<repo-path>] [<directory>]` from a checkout, `repo-map [<repo-path>] [<directory>]` as an installed dependency

## Where things are stored

- Store of a repository: `<MEMORY_STORE_ROOT or ~/.pi/memory_store>/<name of the primary checkout's directory>` (`repoStoreName(dir)`, also from a linked worktree)
- Overviews: every version of every directory's overview in one add-only log, `overviews.jsonl` in the repository's store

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

## Directory pages

The contract `repo-map-pages` (memory-store `run/contract/repo-map-pages.md`) owns the shapes, errors and staleness rules.

```ts
import { repoStoreName, readPage, writeOverview, renderPage } from "repo-map";

const store = await repoStoreName(dir);
const page = await readPage(dir, "ts", { store });    // at HEAD; { commit } reads another tree
console.log(renderPage(page));                        // markdown, shows the overview's version
const result = await writeOverview({ repositoryDir: dir, store, directory: "ts", base: page.overview?.version ?? null,
  author: { role: "coder", id: "c-1" }, text: "The sources." });  // without text: confirm the current one
if (!result.ok) console.log(result.current.text);    // stale_base: someone wrote a newer version first
```

- An overview is stale when, since its latest version, a file of its directory was added, removed or had its header changed, a child directory came or went, or a child's overview text was replaced
- A refused call throws `RepoMapError` with `code` (`no_such_directory`, `no_overview`, `invalid_text`, `invalid_author`)

## Command line

`repo-map [<repo-path>] [<directory>]` (`<repo-path>`: any directory inside a git worktree, default the current directory; `<directory>`: repository-relative, default the root; a directory needs both; no flags)

- Prints `renderPage` of the directory's page at HEAD
- Exit codes:
  - 0: printed, nothing on stderr
  - 1: reading failed (no git repository, no commit, unknown directory): `repo-map: <message>` on stderr, nothing on stdout
  - 2: usage error (any flag, a third argument): the usage line on stderr, nothing read
- Reads only: no git write, no store write; the store root is memory-store's own (`MEMORY_STORE_ROOT`, else `~/.pi/memory_store`)
