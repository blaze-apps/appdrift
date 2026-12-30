# AppDrift MCP Server

[![blaze-apps/appdrift MCP server](https://glama.ai/mcp/servers/blaze-apps/appdrift/badges/score.svg)](https://glama.ai/mcp/servers/blaze-apps/appdrift)

AppDrift is operated by [Blaze Apps LLC](https://appdrift.co/about).

App Store and Google Play lookups for Claude Code, Codex, Claude Desktop, Cursor or another MCP client. Without an account it checks where an app ranks for a keyword, reads the stores' own search autocomplete, scores a listing and tests an app name. With an AppDrift API key it also reads your tracked keywords and action plan, generates or translates listing copy and applies accepted fields to an editable AppDrift draft. Nothing here publishes to Apple or Google.

## Hosted MCP and Claude plugin

Paste `https://mcp.appdrift.co/mcp` into an MCP client that supports Streamable HTTP and no authentication. In Claude, [connect AppDrift](https://claude.ai/directory/appdrift) or [install the plugin with four workflows](https://claude.ai/customize/plugins/id/0148d570-b7f2-4940-b175-0c9bce37fd3b%40anthropic-plugin-directory?via=directory). In ChatGPT use a custom app where developer mode is available. No local installation or AppDrift account is required. [Setup and limits](https://appdrift.co/docs/mcp#remote) · [Privacy](https://appdrift.co/privacy).

**First check** — Ask “Use AppDrift to check US ranks for language learning on iOS (570060128) and Android (com.duolingo), one store at a time. Report the rank, depth and time for each. If a store is busy, give its retry time.” [Walkthrough](https://appdrift.co/docs/mcp#first-check)

### Compare both stores from a terminal

From this repository with Node.js 22 or newer, run the following commands. The script sends the four public inputs to AppDrift over HTTPS. It needs no API key.

```sh
npm ci --ignore-scripts
node scripts/compare-ranks.mjs us "language learning" 570060128 com.duolingo
```

To review tracking, add `--review` before the country. The optional links open the rank checker for supported storefronts. The store ID and phrase stay in the link fragment. The page receives a generic CLI referral tag. Verify the inputs, press Check rank and choose whether to track. The command itself never starts tracking.

The JSON contains one row per store with the rank, depth and observation time. A missing rank stays null. An error keeps the other result and returns a nonzero exit code. Follow the retry time in the message. Use only public search terms.

For the four workflows in Claude Code, install the plugin once:

```
/plugin marketplace add blaze-apps/appdrift
/plugin install appdrift-aso@appdrift
```

Alternatively, run `/plugin marketplace add blaze-apps/appdrift` followed by `/plugin install appdrift-aso@appdrift`. To connect just the tools, use `claude mcp add --transport http appdrift https://mcp.appdrift.co/mcp`. Choose one installation to avoid duplicate tools.

Try “Compare Duolingo (570060128 and com.duolingo) for language learning in the US on both stores. Show search depth and when each result was observed.”

The hosted server offers seven read-only tools. Find an app, check keyword rank, read suggestions, estimate difficulty, sample competitor keywords, review a public listing or check an app name. These requests send lookup inputs to AppDrift and may reach the stores. Send only public data. Never include credentials. Requests share limits. Check timestamps for cached results. No account access, screenshot generation or publishing is available over HTTP.

## Local client

This package is a small local **stdio** client for the [AppDrift API](https://appdrift.co/docs/mcp). It requires **Node.js 22 or later**.

### Install locally

Choose one client. You need Node.js 22 or newer. Queries go to AppDrift. The seven public lookups run without a key.

### Claude Code

```sh
claude mcp add --transport stdio appdrift -- npx -y appdrift-mcp@0.5.0
claude mcp list
```

### Codex

```sh
codex mcp add appdrift -- npx -y appdrift-mcp@0.5.0
codex mcp list
```

### Compare the same keyword in two stores

Open a new session and try this prompt.

> Check the US rank for “language learning” with AppDrift on iOS (570060128) and Android (com.duolingo). Show the top two apps, search depth and cache time for each store.

[See a dated result](https://appdrift.co/mcp#compare-ranks) or use the [rank check skill](skills/appdrift-rank-check/SKILL.md) for repeat checks. Store searches may be cached for up to 72 hours. A missing rank only means the app was absent from the results inspected.

[Client setup and the tool list](https://appdrift.co/docs/mcp#terminal) · [npm package](https://www.npmjs.com/package/appdrift-mcp)

### Claude Desktop, Cursor and other JSON clients

Free lookups, no account and no key:

```json
{
  "mcpServers": {
    "appdrift": {
      "command": "npx",
      "args": ["-y", "appdrift-mcp"]
    }
  }
}
```

Restart the client and ask, for example, "find my app on the App Store and check where it ranks for three keywords I should care about". The free lookups share a public budget: about 20 lookups per 15 minutes per network, and 15 an hour for `competitor_keywords`.

With an account, add your key:

```json
{
  "mcpServers": {
    "appdrift": {
      "command": "npx",
      "args": ["-y", "appdrift-mcp"],
      "env": { "APPDRIFT_API_KEY": "ad_live_your_key_here" }
    }
  }
}
```

1. Create a key in the [Developers dashboard](https://appdrift.co/dashboard/developers). API access is available on eligible paid plans. Eligible first subscriptions have a seven-day trial with a card; the trial adds no tokens. [Current plans and token packs](https://appdrift.co/pricing).
2. Replace the placeholder in your client's local MCP configuration. Keep the key out of shared configuration and source control.
3. Restart the client. Ask it to call `account_status`, then `list_apps`. These calls consume no AI tokens.
4. Choose the returned app UUID before asking for its tracked keywords. Review proposed text before allowing a paid action or a saved-draft change.

On the first run, `npx` downloads the package and its dependencies. If the client cannot find `npx`, use its absolute local executable path.

**Without the npm registry:** AppDrift also hosts this version as an archive. Use `https://appdrift.co/downloads/appdrift-mcp-0.5.0.tgz` in `args` in place of `appdrift-mcp`, and check it against its [SHA-256 checksum](https://appdrift.co/downloads/appdrift-mcp-0.5.0.tgz.sha256). The archive includes the complete wrapper; `npx` still downloads its two runtime dependencies from the npm registry.

## Screenshot creation, preview and export

Version 0.5.0 adds screenshot projects. Install the local browser once for previews and exports.

```sh
npx -y appdrift-mcp@0.5.0 --install-browser
```

On Linux, Chromium also needs its standard system libraries (`npx playwright@1.64.1 install-deps chromium`). The browser runs on the machine hosting this MCP server. Its renderer uses bundled fonts and device artwork and blocks external network requests.

Ask your agent: "Use these three local PNG captures to create an iOS screenshot project in AppDrift. Write short, factual captions, preview every screen, then export iPhone 6.9 and 6.5 inch PNGs to my chosen folder."

| Tool | Result |
| --- | --- |
| `screenshot_options` | Supported styles, export sizes and setup. No account required. |
| `create_screenshot_project` | Upload 3–8 captures with agent-supplied headlines/captions and save a native, editable project. |
| `list_screenshot_projects` | Up to 100 recent projects created through MCP. |
| `preview_screenshot_project` | One 480px image for the agent to inspect. |
| `export_screenshot_project` | Current source-language designs as opaque RGB PNGs in a new local subfolder. |

Screenshot account tools require an API key on an eligible paid plan, including Basic. They consume **no AppDrift AI tokens** because your agent supplies the copy. Captures and captions are uploaded to your AppDrift workspace. AppDrift does not send them to an AI provider in this flow; your MCP client has its own data handling policy.

Use absolute PNG/JPEG file paths. Each image must be portrait, at least 200px wide, at most 4096px per side, 12 megapixels and 3 MiB. The whole campaign is limited to 48 megapixels. Supply 3–8 slides, each with a headline (up to 56 characters) and optional caption (up to 120). Styles are `editorial`, `bold` and `minimal`; `brand_color` accepts a hex color. A fresh UUID `request_id` identifies the creation: after a timeout, retry the **same input and UUID** to retrieve the saved project without duplicating it. Changing the input requires a new UUID.

Initial export presets are iPhone 6.9 inch (1320×2868), iPhone 6.5 inch (1284×2778) and Google Play phone (1080×1920). Projects can be edited in the normal AppDrift editor using the returned link. MCP exports read the source language and canonical device designs; use the editor for translations, other devices and advanced artwork. It does not capture your simulator, select premium templates or upload to stores. Uploaded artwork must remain PNG/JPEG and within the size limits after editor changes.

Exports create a fresh subfolder and never overwrite existing files. An `export.json` manifest records the files and receipt. If receipt confirmation fails, the files are still usable; the tool reports that explicitly. A failed render may leave partial files but records no completed export. Review each image before uploading it to a store. This is a new release; its automated checks are not a long-term reliability claim.

## App identifiers

Version 0.4.0 uses the UUID returned by `list_apps` for all account app tools. Upgrade older clients and restart them before calling these tools; numeric AppDrift app IDs are no longer accepted. Existing apps, saved drafts and keywords are retained. Public store IDs used by the free lookup tools keep their existing format.

## Tools and costs

**Free, no key:** live store lookups. They read public store data only, never an account.

| Tool | Result |
| --- | --- |
| `find_app` | Up to five apps matching a name, with the store id the other lookups take. |
| `check_keyword_rank` | Where one app ranks today for one keyword in one storefront. The App Store is read about 200 results deep and Google Play about 30; below that the rank is unknown, not zero. |
| `keyword_suggestions` | The store's own search autocomplete for a seed term. No search-volume figure exists and none is invented. |
| `keyword_difficulty` | Competitor-based difficulty/popularity heuristics. These are not measured keyword demand or ranking probability. Store collection can fail or be incomplete. |
| `listing_score` | A 0–100 listing-quality heuristic with tips per part. The App Store's subtitle and keyword field are not public and are left out. Not a store ranking. |
| `check_app_name` | Exact and close matches for a candidate name in one storefront. No trademark check. |
| `competitor_keywords` | Up to 12 likely keywords for an app, each tested with a live search. A sample, never the full list of keywords an app ranks for. |

**With a key, no additional AI tokens:** API access requires an eligible account plan.

| Tool | Result |
| --- | --- |
| `list_apps` | Apps connected to the account, including the ID used by app-scoped tools. |
| `app_keywords` | Tracked keywords and latest observed ranks for the selected app. |
| `app_opportunities` | Tracked keywords ranked 11–30, ordered by the legacy difficulty heuristic; candidates to review, not predicted gains. |
| `action_plan` | The account's prioritized ASO actions. |
| `account_status` | Plan and remaining AI-token balance. |
| `apply_optimization` | **Changes saved content:** applies accepted `title`, `subtitle`, `keywords` or `short_description` fields to the app's editable draft. Review and store publishing remain separate. |

**AI tools:** AppDrift charges for successful processing. Check the returned token charge and account balance. The client never retries these actions automatically.

| Tool | Cost | Result |
| --- | --- | --- |
| `optimize_for_keyword` | 3 tokens | Proposed title/subtitle/keyword changes and rationale. |
| `generate_metadata` | 1 per short field; 2 per long field | Listing fields generated from the app brief. |
| `translate_metadata` | Per language: 1 normally; 3 for `description`; 5 for `full_description` | One field translated into 1–15 distinct locales. |

Paid operations and `apply_optimization` are advertised as writes to MCP clients. A timeout or lost response **does not prove that the server stopped processing or charged nothing**. Check the account and draft before retrying. Free lookups send the app id, keyword or name you ask about and no credentials. With a key, the client sends your API key and supplied listing text to the configured AppDrift API; AI requests may use the account's configured AI provider.

The `keyword_difficulty` tool is separate from the experimental Keyword analyzer. Its scores do not predict rank, traffic or download gains. Without a key it reads the public checker; with a key, the account API.

## Configuration

| Environment variable | Required | Default |
| --- | --- | --- |
| `APPDRIFT_API_KEY` | No | None: the free lookups run. Create a key in the Developers dashboard for account and AI tools. |
| `APPDRIFT_API_BASE` | No | AppDrift production API. Change only to an endpoint you trust with the key and listing text. HTTPS required; HTTP permitted only for loopback development. |
| `APPDRIFT_REQUEST_TIMEOUT_MS` | No | `90000`; permitted range `1000`–`120000`. |

The client rejects redirects, bounds response size, validates tool inputs before requests and returns authored error messages instead of provider errors or stack traces. These safeguards do not replace backend authorization or review of an agent's proposed actions.

## Troubleshooting

- **No tools:** confirm Node 22+ and `npx` availability. MCP protocol messages use stdout; startup errors use stderr.
- **Only seven tools:** no `APPDRIFT_API_KEY` reached the server, so it runs the free lookups. Set the key in the client's `env` and restart it.
- **"The free lookup budget for this network is used up":** the public lookups are rate limited per network. Wait a few minutes.
- **Invalid or revoked key:** create or select an active key in Developers and update the local config.
- **Insufficient tokens:** inspect `account_status` and current [token options](https://appdrift.co/pricing). A trial itself adds no tokens.
- **No editable draft:** create the app's draft in AppDrift, then apply only the fields you reviewed.
- **No store results:** try again later. A missing score is not zero competition.
- **Timeout after a paid action:** inspect balance and saved state before requesting the action again.

## Development

Within a source checkout, run `npm ci`, `npm test` and `npm run verify:package`. Integration checks launch the actual stdio process against local fixture APIs; they do not use production credentials or spend tokens. Package verification packs only the declared runtime files, installs the archive through a local HTTP URL into a clean directory and runs the integration suite against the installed executable.

## License

MIT. See [LICENSE](./LICENSE).

## Walkthrough

[Watch the MCP client walkthrough](https://raw.githubusercontent.com/blaze-apps/appdrift/main/demo/appdrift-aso-1.0.mp4) (72 seconds). Five examples use captured public tool responses. The last three show expected behavior outside the scope of this connector.
