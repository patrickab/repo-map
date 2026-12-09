# repo-map

The directory pages of a repository (overview with versions and staleness, own files with their header comments, child directories) and its module map, on the memory-store library.

## Install

- memory-store is the GitHub dependency `github:patrickab/memory-store#<sha>`, pinned by commit in `package.json` and `bun.lock`
  - Move the pin once the new commit is pushed to GitHub: `bun add github:patrickab/memory-store#<new-sha>` (rewrites both files; `bun update memory-store` keeps a sha pin unchanged)
  - Test an unpushed memory-store change: `bun link` in the memory-store checkout, then `bun link memory-store` here; never commit the result, `bun install --frozen-lockfile` restores the pin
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

const text = await readModuleMap(dir);                                  // rendered markdown
const narrow = await readModuleMap(dir, { directories: ["ts/pages"] });  // only that part
```

- `directories` narrows the map to the listed directories, in the same format; without it the output is the whole map
  - A listed directory shows its own files and child folders; a child folder shows its line only, not its content
  - Each ancestor of a listed directory shows its folder line only
  - `""` names the root: its files and top-level folders
  - A listed directory that is not a folder of the tree throws `RepoMapError` `no_such_directory`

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

- Page of a directory at a commit (default HEAD), read from that commit's tree, never the working tree:
  - Overview: the latest stored version with its version id, author (role, id), time and stale reasons; `null` when none was written
  - Files: its own files, each with the whole comment at its top (lines without comment markers, relative indentation kept), `null` without one
  - Children: its direct child directories, each with the first line of its overview, `null` without one
- Directories with a page: the root (`""`) and every folder of the module tree at that commit (same rule as the module map, with the `.repomapignore` of that commit); a test folder, an excluded or emptied folder, a file or a path with `./` or a trailing `/` throws `no_such_directory`
- Who describes what:
  - A file: its header comment, in the repository only
  - A directory: its overview, stored in memory-store only
- Overview versions: items of one add-only memory-store log, `overviews.jsonl` in the repository's store; a write adds one item, nothing is edited or removed, older versions keep their author and time
- An overview of a directory that no longer exists is never shown, neither as page nor as a child's line
- A read creates nothing in the store

```ts
import { repoStoreName, readPage, writeOverview, renderPage } from "repo-map";

const store = await repoStoreName(dir);
const page = await readPage(dir, "ts", { store });    // at HEAD; { commit } reads another tree
console.log(renderPage(page));                        // markdown, shows the overview's version
const result = await writeOverview({ repositoryDir: dir, store, directory: "ts", base: page.overview?.version ?? null,
  author: { role: "coder", id: "c-1" }, text: "The sources." });  // without text: confirm the current one
if (!result.ok) console.log(result.current.text);    // stale_base: someone wrote a newer version first
```

### Staleness

- By content, not by commits: each version stores a baseline, a digest of every own file's header comment and of every child's latest overview text; a read compares it with the same digests at its commit
  - Commits that change nothing of these do not mark it; amend, squash and rebase with the same content change nothing
- Reasons, sorted by path, then kind:
  - `file_added`: an own file that the baseline lacks
  - `file_removed`: a file of the baseline that is gone
  - `header_changed`: an own file whose header comment differs (the whole comment, not only its first line)
  - `child_added`: a child directory that the baseline lacks
  - `child_removed`: a child directory of the baseline that is gone
  - `child_overview_replaced`: a child's overview text differs, also when the child got its first overview
- Every successful write resets the baseline of its own directory; the parent is never written, its mark follows from the digests:
  - A new or changed text marks the parent with `child_overview_replaced`
  - A confirm, or a write of the unchanged text, does not mark the parent

### Writing an overview

- `base`: the version the writer read (`page.overview.version`, shown by `renderPage`); `null` when no overview existed
- `text`: trimmed and stored as a new version; omitted, the current text is confirmed as a new version with the new author and time
- `commit`: the tree the write is checked against, default HEAD
- A refused write is a result, not a throw: `{ ok: false, reason: "stale_base", current }` when `base` is not the latest version, with the newer overview and its stale reasons; nothing is written
  - Of two first writes (`base: null`) of one directory, one is stored and the other gets `stale_base`
- Success answers `{ ok: true, overview }`: the new version with no stale reason
- Text limit: 4,000 characters after trimming

### Errors

`RepoMapError` with `code`. `writeOverview` checks author, text and directory, in this order, before anything is written:

- `invalid_author`: role or id empty after trimming, or more than one line
- `invalid_text`: text empty after trimming or over 4,000 characters; the message names the limit
- `no_such_directory`: the directory has no page at the commit (readPage, writeOverview, readModuleMap with `directories`)
- `no_overview`: a confirm (no `text`) or a `base` naming a version while the directory has no overview

Other failures (git, an unknown commit, memory-store I/O) propagate as plain `Error`.

## Command line

`repo-map [<repo-path>] [<directory>]` (`<repo-path>`: any directory inside a git worktree, default the current directory; `<directory>`: repository-relative, default the root; a directory needs both; no flags)

- Prints `renderPage` of the directory's page at HEAD
- Exit codes:
  - 0: printed, nothing on stderr
  - 1: reading failed (no git repository, no commit, unknown directory): `repo-map: <message>` on stderr, nothing on stdout
  - 2: usage error (any flag, a third argument): the usage line on stderr, nothing read
- Reads only: no git write, no store write; the store root is memory-store's own (`MEMORY_STORE_ROOT`, else `~/.pi/memory_store`)
