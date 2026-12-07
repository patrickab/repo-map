import { expect, test } from "bun:test";

test("the plugin entry loads", async () => {
  expect(await import("./index.ts")).toBeDefined();
});
