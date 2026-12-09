import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { RepoMapError, type Author } from "../types.ts";
import { cleanUpTestWorld, createTemporaryDirectory } from "../module-map/test-support.ts";
import { appendOverview, latestOverviews, type AppendResult, type Baseline, type StoredOverview } from "./overviews.ts";

afterEach(cleanUpTestWorld);

const STORE = "repo";
const PARALLEL_APPENDS = 5;
const coder: Author = { role: "coder", id: "c-1" };
const scout: Author = { role: "scout", id: "s-2" };
const baseline: Baseline = { files: { "ts/a.ts": "d1", "ts/b.ts": null }, children: { "ts/sub": "d2", "ts/empty": null } };

function storeOptions() {
  return { store: STORE, root: createTemporaryDirectory() };
}

function storedOf(result: AppendResult): StoredOverview {
  if (!result.ok) throw new Error(`expected a stored version, got current ${JSON.stringify(result.current)}`);
  return result.stored;
}

async function expectNoOverview(promise: Promise<unknown>): Promise<void> {
  const error = await promise.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RepoMapError);
  expect((error as RepoMapError).code).toBe("no_overview");
}

describe("appendOverview", () => {
  test("a first append with base null is stored and read back unchanged", async () => {
    const options = storeOptions();
    const stored = storedOf(await appendOverview(options, { directory: "ts", base: null, author: coder, text: "The sources.", baseline }));

    expect(stored).toMatchObject({ directory: "ts", text: "The sources.", author: coder, baseline });
    expect(stored.version).not.toBe("");
    expect(new Date(stored.time).toISOString()).toBe(stored.time);
    expect((await latestOverviews(options)).get("ts")).toEqual(stored);
  });

  test("an append on the latest version makes a new latest one; directories stay apart", async () => {
    const options = storeOptions();
    const first = storedOf(await appendOverview(options, { directory: "ts", base: null, author: coder, text: "v1", baseline }));
    const root = storedOf(await appendOverview(options, { directory: "", base: null, author: coder, text: "root", baseline }));
    const second = storedOf(await appendOverview(options, { directory: "ts", base: first.version, author: scout, text: "v2", baseline: { files: {}, children: {} } }));

    expect(second.version).not.toBe(first.version);
    expect(second).toMatchObject({ text: "v2", author: scout, baseline: { files: {}, children: {} } });
    const latest = await latestOverviews(options);
    expect(latest.get("ts")).toEqual(second);
    expect(latest.get("")).toEqual(root);
    expect(latest.size).toBe(2);
  });

  test("an older base and a second first append are refused with the stored latest", async () => {
    const options = storeOptions();
    const first = storedOf(await appendOverview(options, { directory: "ts", base: null, author: coder, text: "v1", baseline }));
    const second = storedOf(await appendOverview(options, { directory: "ts", base: first.version, author: coder, text: "v2", baseline }));

    const onOlderBase = await appendOverview(options, { directory: "ts", base: first.version, author: scout, text: "late", baseline });
    const secondFirst = await appendOverview(options, { directory: "ts", base: null, author: scout, text: "also first", baseline });

    expect(onOlderBase).toEqual({ ok: false, current: second });
    expect(secondFirst).toEqual({ ok: false, current: second });
    expect((await latestOverviews(options)).get("ts")).toEqual(second);
  });

  test("of several appends started together with the same base exactly one is stored", async () => {
    const options = storeOptions();
    const appends = Array.from({ length: PARALLEL_APPENDS }, (_, index) =>
      appendOverview(options, { directory: "ts", base: null, author: coder, text: `text ${index}`, baseline }),
    );
    const results = await Promise.all(appends);

    const stored = results.filter((result) => result.ok).map(storedOf);
    expect(stored).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual(Array(PARALLEL_APPENDS - 1).fill({ ok: false, current: stored[0] }));
    expect((await latestOverviews(options)).get("ts")).toEqual(stored[0]);
  });

  test("an omitted text keeps the latest text", async () => {
    const options = storeOptions();
    const first = storedOf(await appendOverview(options, { directory: "ts", base: null, author: coder, text: "kept", baseline }));
    const confirmed = storedOf(await appendOverview(options, { directory: "ts", base: first.version, author: scout, baseline }));

    expect(confirmed).toMatchObject({ text: "kept", author: scout });
    expect(confirmed.version).not.toBe(first.version);
  });

  test("no_overview for an omitted text or a non-null base when the directory has no version", async () => {
    const options = storeOptions();
    const other = storedOf(await appendOverview(options, { directory: "other", base: null, author: coder, text: "x", baseline }));

    await expectNoOverview(appendOverview(options, { directory: "ts", base: null, author: coder, baseline }));
    await expectNoOverview(appendOverview(options, { directory: "ts", base: other.version, author: coder, text: "y", baseline }));
    expect([...(await latestOverviews(options)).keys()]).toEqual(["other"]);
  });
});

describe("latestOverviews", () => {
  test("a root without the store answers an empty map and stays empty", async () => {
    const options = storeOptions();

    expect((await latestOverviews(options)).size).toBe(0);
    expect(readdirSync(options.root)).toEqual([]);
  });
});
