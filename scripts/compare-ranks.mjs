#!/usr/bin/env node
// Compare two public searches sequentially. A failed lookup must not erase a successful one.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { pathToFileURL } from "node:url";

export function reviewLink(row) {
  const { status, platform, country, store_id, keyword } = row;
  if (
    !["found", "outside_sample"].includes(status) ||
    !["ios", "android"].includes(platform) ||
    !/^[a-z]{2}$/.test(country) ||
    keyword.length < 2 ||
    keyword.length > 50 ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069\ufffd]/u.test(keyword) ||
    (platform === "ios"
      ? !/^[1-9]\d{0,11}$/.test(store_id)
      : store_id.length > 150 || !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(store_id))
  )
    return;
  const fields = new URLSearchParams({ store: platform, country, id: store_id, keyword });
  return "https://appdrift.co/tools/rank-checker?utm_source=appdrift_cli&utm_medium=referral#" + fields;
}

export async function compare(client, [country, keyword, ios, android, ...rest]) {
  if (
    !/^[a-z]{2}$/i.test(country ?? "") ||
    !keyword?.trim() ||
    !/^\d{5,15}$/.test(ios ?? "") ||
    !/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/.test(android ?? "") ||
    rest.length
  )
    throw new Error("Use COUNTRY 'keyword' IOS_ID ANDROID_PACKAGE");
  const rows = [];
  for (const [platform, store_id] of [
    ["ios", ios],
    ["android", android],
  ]) {
    const args = { platform, store_id, country: country.toLowerCase(), keyword: keyword.trim() };
    try {
      const reply = await client.callTool({ name: "check_keyword_rank", arguments: args }, undefined, {
        timeout: 45000,
      });
      const text = reply.content?.[0]?.text;
      if (reply.isError) {
        rows.push({ ...args, status: "error", message: text || "Store unavailable" });
        continue;
      }
      const data = reply.structuredContent ?? JSON.parse(text);
      if (
        !Number.isInteger(data.searchDepth) ||
        data.searchDepth < 1 ||
        !data.as_of ||
        (data.rank !== null &&
          (!Number.isInteger(data.rank) || data.rank < 1 || data.rank > data.searchDepth))
      )
        throw Error();
      rows.push({
        ...args,
        status: data.rank === null ? "outside_sample" : "found",
        rank: data.rank,
        depth: data.searchDepth,
        as_of: data.as_of,
        freshness: data.freshness,
        refresh_failed: data.refresh_failed,
      });
    } catch {
      rows.push({
        ...args,
        status: "error",
        message: "No usable rank response. Check the connection before retrying.",
      });
    }
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const client = new Client({ name: "appdrift-rank-comparison", version: "0.1.0" }, { capabilities: {} });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("https://mcp.appdrift.co/mcp")));
    const review = process.argv[2] === "--review";
    const rows = await compare(client, process.argv.slice(review ? 3 : 2));
    if (review) for (const row of rows) row.review_url = reviewLink(row);
    console.log(JSON.stringify(rows, null, 2));
    if (rows.some((row) => row.status === "error")) process.exitCode = 1;
  } catch (e) {
    console.error(
      e.message.startsWith("Use COUNTRY") ? e.message : "Could not connect to the public AppDrift server.",
    );
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}
