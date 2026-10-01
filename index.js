#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import Ajv from "ajv";
import { createApiClient, PublicError } from "./api.js";
import { TOOLS } from "./tools.js";

let callApi;
try {
  callApi = createApiClient(process.env);
} catch (error) {
  console.error(`[appdrift-mcp] ${error instanceof PublicError ? error.message : "Invalid server configuration."}`);
  process.exit(1);
}
const postApi = (path, payload) => callApi(path, { method: "POST", body: JSON.stringify(payload) });
const ajv = new Ajv({ allErrors: false });
const validators = new Map(TOOLS.map((tool) => [tool.name, ajv.compile(tool.inputSchema)]));

const server = new Server(
  { name: "appdrift", version: "0.2.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  try {
    const validate = validators.get(name);
    if (!validate) throw new PublicError("Unknown tool. Call tools/list for supported tools.");
    if (!validate(args)) throw new PublicError(`Invalid arguments for ${name}. Check the required fields, types and limits in its input schema.`);
    let data;
    switch (name) {
      case "keyword_difficulty": {
        const q = new URLSearchParams({
          keyword: String(args.keyword || ""),
          platform: args.platform === "android" ? "android" : "ios",
          country: String(args.country || "us"),
        });
        data = await callApi(`/v1/keyword-difficulty?${q.toString()}`);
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
