#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import Ajv from "ajv";
import { createApiClient, KEY_REQUIRED, PublicError, VERSION } from "./api.js";
import { PUBLIC_TOOLS, TOOLS } from "./tools.js";

if (process.argv.includes("--install-browser")) {
  const { spawnSync } = await import("node:child_process");
  const { createRequire } = await import("node:module");
  const path = await import("node:path");
  const require = createRequire(import.meta.url);
  const cli = path.join(path.dirname(require.resolve("playwright/package.json")), "cli.js");
  const result = spawnSync(process.execPath, [cli, "install", "chromium"], { stdio: "inherit", env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_GC: "1" } });
  process.exit(result.status ?? 1);
}
let callApi;
try {
  callApi = createApiClient(process.env);
} catch (error) {
  console.error(`[appdrift-mcp] ${error instanceof PublicError ? error.message : "Invalid server configuration."}`);
  process.exit(1);
}
const postApi = (path, payload) => callApi(path, { method: "POST", body: JSON.stringify(payload) });
// Without a key only the free store lookups are advertised; nothing here can spend tokens or touch an account.
const tools = callApi.keyless ? TOOLS.filter((tool) => PUBLIC_TOOLS.has(tool.name)) : TOOLS;
if (callApi.keyless) console.error("[appdrift-mcp] No APPDRIFT_API_KEY set: running the free store lookups only.");
const ajv = new Ajv({ allErrors: false });
ajv.addFormat("uuid", /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
const validators = new Map(tools.map((tool) => [tool.name, ajv.compile(tool.inputSchema)]));
const store = (args) => new URLSearchParams({
  platform: args.platform === "android" ? "android" : "ios",
  country: String(args.country || "us").toLowerCase(),
});

const server = new Server(
  { name: "appdrift", version: VERSION },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  try {
    const validate = validators.get(name);
    if (!validate) throw new PublicError(callApi.keyless && TOOLS.some((tool) => tool.name === name) ? KEY_REQUIRED : "Unknown tool. Call tools/list for supported tools.");
    if (!validate(args)) throw new PublicError(`Invalid arguments for ${name}. Check the required fields, types and limits in its input schema.`);
    let data;
    if (["screenshot_options", "create_screenshot_project", "list_screenshot_projects", "preview_screenshot_project", "export_screenshot_project"].includes(name)) {
      const { callScreenshotTool } = await import("./screenshots.js");
      data = await callScreenshotTool(name, args, callApi);
      return data?.content ? data : { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
    switch (name) {
      case "keyword_difficulty": {
        const q = new URLSearchParams({
          keyword: String(args.keyword || ""),
          platform: args.platform === "android" ? "android" : "ios",
          country: String(args.country || "us"),
        });
        data = await callApi(`${callApi.keyless ? "/public/keyword-difficulty/check" : "/v1/keyword-difficulty"}?${q.toString()}`);
        break;
      }
      case "find_app": {
        const q = store(args); q.set("q", String(args.query));
        data = await callApi(`/public/aso-score/search?${q.toString()}`);
        break;
      }
      case "listing_score": {
        const id = String(args.store_id);
        const platform = args.platform || (/^\d+$/.test(id) ? "ios" : "android");
        data = await callApi(`/public/aso-score/${encodeURIComponent(id)}?platform=${platform}`);
        break;
      }
      case "check_keyword_rank": {
        const q = store(args); q.set("keyword", String(args.keyword)); q.set("storeId", String(args.store_id));
        data = await callApi(`/public/rank-check?${q.toString()}`);
        break;
      }
      case "keyword_suggestions": {
        const q = store(args); q.set("seed", String(args.seed));
        data = await callApi(`/public/keyword-suggestions?${q.toString()}`);
        break;
      }
      case "check_app_name": {
        const q = store(args); q.set("name", String(args.name));
        data = await callApi(`/public/name-check?${q.toString()}`);
        break;
      }
      case "competitor_keywords": {
        const q = store(args); q.set("storeId", String(args.store_id));
        data = await callApi(`/public/competitor-keywords?${q.toString()}`);
        break;
      }
      case "list_apps":
        data = await callApi("/v1/apps");
        break;
      case "app_keywords":
        data = await callApi(
          `/v1/apps/${encodeURIComponent(String(args.app_id))}/keywords`
        );
        break;
      case "app_opportunities":
        data = await callApi(
          `/v1/apps/${encodeURIComponent(String(args.app_id))}/opportunities`
        );
        break;
      case "action_plan":
        data = await callApi("/v1/action-plan");
        break;
      case "account_status":
        data = await callApi("/v1/me");
        break;
      case "optimize_for_keyword":
        data = await postApi(
          `/v1/apps/${encodeURIComponent(String(args.app_id))}/optimize`,
          { keyword: String(args.keyword || ""), country: args.country }
        );
        break;
      case "apply_optimization":
        data = await postApi(
          `/v1/apps/${encodeURIComponent(String(args.app_id))}/optimize/apply`,
          { fields: args.fields || {} }
        );
        break;
      case "generate_metadata":
        data = await postApi("/v1/generate-metadata", {
          platform: args.platform,
          app_name: args.app_name,
          app_description: args.app_description,
          fields: args.fields,
          language: args.language,
          keywords: args.keywords,
          target_audience: args.target_audience,
          category: args.category,
        });
        break;
      case "translate_metadata":
        data = await postApi("/v1/translate", {
          field: args.field,
          text: args.text,
          target_languages: args.target_languages,
          source_language: args.source_language,
        });
        break;
      default:
        throw new PublicError("Unknown tool. Call tools/list for supported tools.");
    }
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  } catch (e) {
    return {
      content: [{ type: "text", text: `Error: ${e instanceof PublicError ? e.message : "The request could not be completed. Check your account before retrying a paid or draft-changing action."}` }],
      isError: true,
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
