export const TOOLS = [
  {
    name: "keyword_difficulty",
    description:
      "Read legacy competitor-based keyword scores for App Store or Google Play. Difficulty and popularity are heuristics, not measured search volume or ranking probability. These are separate from the experimental Keyword analyzer. Missing store data can prevent scoring.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "The keyword or phrase to score." },
        platform: {
          type: "string",
          enum: ["ios", "android"],
          description: "Store to score against. Defaults to ios.",
        },
        country: {
          type: "string",
          description: "Two-letter country code (e.g. us, gb, de). Defaults to us.",
        },
      },
      required: ["keyword"],
    },
  },
  {
    name: "list_apps",
    description:
      "List the apps connected to this AppDrift account (id, name, platform, bundle id, status). Use the id with the other app-scoped tools.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "app_keywords",
    description:
      "List an app's tracked keywords with their latest store rank. Use list_apps first to get the app id.",
    inputSchema: {
      type: "object",
      properties: {
        app_id: { type: "number", description: "The AppDrift app id (from list_apps)." },
      },
      required: ["app_id"],
    },
  },
  {
    name: "app_opportunities",
    description:
      "List tracked keywords ranked 11-30, ordered by the legacy difficulty heuristic. These are candidates for review, not predicted ranking gains or ROI.",
    inputSchema: {
      type: "object",
      properties: {
        app_id: { type: "number", description: "The AppDrift app id (from list_apps)." },
      },
      required: ["app_id"],
    },
  },
  {
    name: "action_plan",
    description:
      "Get this week's prioritized ASO action plan across all connected apps — keyword pushes, rank drops, review themes, competitor overtakes, and localization gaps, each with a concrete recommended action.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "account_status",
    description:
      "Check the account's plan and remaining AI-token balance. Free. Call this before a paid tool if you're unsure the account can afford it.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "optimize_for_keyword",
    description:
      "PAID (3 AppDrift tokens, charged only on success). Prepare an AI rewrite of an app's title/subtitle/keywords toward a target keyword. Returns a before/after diff with rationale — nothing is published; use apply_optimization to write the accepted fields to the app's draft version.",
    inputSchema: {
      type: "object",
      properties: {
        app_id: { type: "number", description: "The AppDrift app id (from list_apps)." },
        keyword: { type: "string", description: "The target keyword to optimize toward." },
        country: { type: "string", description: "Storefront country code (e.g. us). Optional." },
      },
      required: ["app_id", "keyword"],
    },
  },
  {
    name: "apply_optimization",
    description:
      "No additional tokens. Write accepted optimization fields (from optimize_for_keyword's `proposed`) into the app's editable draft version. The change still goes through AppDrift's normal review → publish flow; nothing hits the store directly.",
    inputSchema: {
      type: "object",
      properties: {
        app_id: { type: "number", description: "The AppDrift app id." },
        fields: {
          type: "object",
          description: "Field → new value map, e.g. {\"subtitle\": \"...\"}.",
        },
      },
      required: ["app_id", "fields"],
    },
  },
  {
    name: "generate_metadata",
    description:
      "PAID (1 AppDrift token per short field, 2 per long field; charged only on success). Generate ASO-optimized store metadata from an app brief. iOS fields: name, subtitle, promotional_text, description, keywords. Android fields: title, short_description, full_description.",
    inputSchema: {
      type: "object",
      properties: {
        platform: { type: "string", enum: ["ios", "android"], description: "Defaults to ios." },
        app_name: { type: "string", description: "The app's name." },
        app_description: { type: "string", description: "What the app does (min 20 chars) — the richer, the better the output." },
        fields: {
          type: "array",
          items: { type: "string" },
          description: "Subset of fields to generate. Defaults to all fields for the platform.",
        },
        language: { type: "string", description: "Target locale (e.g. en-US, de-DE). Defaults to en-US." },
        keywords: { type: "array", items: { type: "string" }, description: "Target keywords to weave in." },
        target_audience: { type: "string" },
        category: { type: "string" },
      },
      required: ["app_name", "app_description"],
    },
  },
  {
    name: "translate_metadata",
    description:
      "PAID (per language: 1 AppDrift token, 3 for description, 5 for full_description; charged only on success). Translate one metadata field into up to 15 languages with ASO-aware localization. Fields: title, subtitle, description, whats_new, promotional_text, android_title, short_description, full_description, recent_changes.",
    inputSchema: {
      type: "object",
      properties: {
        field: { type: "string", description: "Which metadata field the text is." },
        text: { type: "string", description: "The source text to translate." },
        target_languages: {
          type: "array",
          items: { type: "string" },
          description: "Locale codes to translate into (max 15), e.g. [\"de-DE\", \"ja\"].",
        },
        source_language: { type: "string", description: "Source locale. Defaults to en-US." },
      },
      required: ["field", "text", "target_languages"],
    },
  },
];

const string = (minLength = 1, maxLength = 4000) => ({ type: "string", minLength, maxLength });
const locale = { ...string(2, 35), pattern: "^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$" };
const country = { ...string(2, 2), pattern: "^[A-Za-z]{2}$" };
const appId = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const strings = (items, minItems, maxItems) => ({ type: "array", items, minItems, maxItems, uniqueItems: true });
const generatedFields = ["name", "subtitle", "promotional_text", "description", "keywords", "title", "short_description", "full_description"];
const translatedFields = ["title", "subtitle", "description", "whats_new", "promotional_text", "android_title", "short_description", "full_description", "recent_changes"];
const readTools = new Set(["keyword_difficulty", "list_apps", "app_keywords", "app_opportunities", "action_plan", "account_status"]);

// Schemas are both advertised to clients and enforced before an API request.
for (const tool of TOOLS) {
  const schema = tool.inputSchema;
  schema.additionalProperties = false;
  for (const [name, property] of Object.entries(schema.properties)) {
    let constraints;
    if (name === "app_id") constraints = appId;
    else if (name === "country") constraints = country;
    else if (["language", "source_language"].includes(name)) constraints = locale;
    else if (name === "keyword") constraints = string(2, tool.name === "optimize_for_keyword" ? 60 : 200);
    else if (name === "app_name") constraints = string(1, 200);
    else if (name === "app_description") constraints = string(20, 20000);
    else if (name === "text") constraints = string(1, 20000);
    else if (name === "target_languages") constraints = strings(locale, 1, 15);
    else if (name === "keywords") constraints = strings(string(1, 200), 0, 20);
    else if (name === "field") constraints = { type: "string", enum: translatedFields };
    else if (name === "fields" && tool.name === "generate_metadata") constraints = strings({ type: "string", enum: generatedFields }, 1, 5);
    else if (name === "fields" && tool.name === "apply_optimization") constraints = {
      type: "object", minProperties: 1, additionalProperties: false,
      properties: { title: string(1, 30), subtitle: string(1, 30), keywords: string(1, 100), short_description: string(1, 80) },
    };
    else if (property.type === "string" && !property.enum) constraints = string(1, 2000);
    if (constraints) Object.assign(property, constraints);
  }
  if (tool.name === "generate_metadata") {
    schema.allOf = [
      { if: { properties: { platform: { const: "android" } }, required: ["platform"] },
        then: { properties: { fields: { type: "array", items: { enum: ["title", "short_description", "full_description"] } } } },
        else: { properties: { fields: { type: "array", items: { enum: ["name", "subtitle", "promotional_text", "description", "keywords"] } } } } },
      { if: { anyOf: [ { not: { required: ["fields"] } }, { properties: { fields: { type: "array", contains: { enum: ["name", "title"] } } }, required: ["fields"] } ] },
        then: { properties: { app_name: { type: "string", maxLength: 30 } } } },
    ];
  }
  tool.annotations = {
    readOnlyHint: readTools.has(tool.name),
    destructiveHint: tool.name === "apply_optimization",
    idempotentHint: readTools.has(tool.name),
    openWorldHint: true,
  };
}
