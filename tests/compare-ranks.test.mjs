import test from "node:test";
import assert from "node:assert/strict";
import { compare } from "../scripts/compare-ranks.mjs";
const args = ["tr", "dil öğrenme", "570060128", "com.duolingo"];
test("keeps a missing rank and a busy other store separate", async () => {
  const calls = [];
  const rows = await compare(
    {
      callTool: async ({ arguments: a }) => {
        calls.push(a);
        return a.platform === "ios"
          ? { structuredContent: { rank: null, searchDepth: 8, as_of: "2026-12-29T00:00:00Z" } }
          : { isError: true, content: [{ text: "Retry in 30 seconds." }] };
      },
    },
    args,
  );
  assert.deepEqual(
    calls.map((c) => [c.country, c.keyword, c.platform]),
    [
      ["tr", "dil öğrenme", "ios"],
      ["tr", "dil öğrenme", "android"],
    ],
  );
  assert.equal(rows[0].rank, null);
  assert.equal(rows[0].status, "outside_sample");
  assert.equal(rows[1].status, "error");
  assert.match(rows[1].message, /30 seconds/);
});
test("fails closed on malformed input and result", async () => {
  await assert.rejects(compare({}, ["usa", ...args.slice(1)]));
  const rows = await compare({ callTool: async () => ({ structuredContent: { rank: 0 } }) }, args);
  assert.ok(rows.every((r) => r.status === "error"));
});
