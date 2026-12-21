# Twiggy Genie

Order a simulated meal using chat or an MCP client. The same eight tool handlers serve both paths. All prices are in INR. The catalogue, customers created by the evaluation script, and deliveries are fictional. No order reaches a restaurant and no payment is collected.

[Open Genie](https://twiggy-genie-mcp.pages.dev) · [Architecture](ARCHITECTURE.md) · [Walkthrough](WALKTHROUGH.md)

## Try it

1. Use the default guest cart, or select **Sign in** and **Create account** to save an order history. Use sample details only.
2. Choose **Edit** to set your city, address, diet, allergens and maximum order total.
3. Try “Order paneer tikka”, “Make it two”, then “Swap the paneer for something less spicy”. Ask for changes before saying “yes”.
4. Watch the trace under Genie and the order status in chat. The simulator advances every 15 seconds. Cancellation closes when preparation starts.
5. Try “My usual” after a single-dish order. “Surprise me” uses Indian local time. Try “Mujhe ek masala dosa chahiye” followed by “haan”.

Selecting the microphone captures a transcript for review. Press send after checking it. The speaker button reads a reply aloud. Browser support and permissions vary. Speech recognition may send audio to the browser vendor. Use text if you prefer.

For a group order, add a dish, select **Invite friends to add dishes** and share the generated link privately. It expires after 30 minutes. Anyone with the link can add eligible items until you turn sharing off, clear the cart or place the order. The link grants no authority to check out. Friends joining in a new browser start on a vegetarian guest profile.

## Run on Windows, macOS or Linux

Install Node.js 24 with npm. Run these commands in the folder containing this README.

```powershell
npm ci
npm start
```

Open [localhost:8787](http://localhost:8787). Startup bundles the client, applies pending migrations and opens a SQLite file in `.local/`. No API keys or external database are required. Restart the development process after changes. To change the port in PowerShell, set `$env:PORT = '3000'` before starting.

In a second shell, run the checks.

```powershell
npm test
npm run smoke
npm run eval
npm run seed
```

The tests, smoke test and evaluations create their own isolated HTTP listener and in-memory database by default. The smoke test uses the official TypeScript SDK client. The catalogue is generated deterministically in memory. The seed command exports the same restaurants and dishes as JSON and CSV to `data/generated/`.

## Get an evaluator token

Send `POST /api/eval/token` with JSON. Each request creates a fresh, isolated profile and returns a bearer token valid for 24 hours. PowerShell example for the hosted app follows.

```powershell
$base = 'https://twiggy-genie-mcp.pages.dev'
$profile = @{diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500} | ConvertTo-Json
$token = (Invoke-RestMethod -Uri "$base/api/eval/token" -Method Post -ContentType 'application/json' -Body $profile).token
$headers = @{Authorization="Bearer $token"; Accept='application/json, text/event-stream'}
$rpc = '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
(Invoke-RestMethod -Uri "$base/mcp" -Method Post -Headers $headers -ContentType 'application/json' -Body $rpc).result.tools.name
```

Supported diet values are `veg`, `jain`, `eggetarian` and `nonveg`. The cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Bangalore, Bombay, New Delhi and Madras are accepted aliases. Budget is a positive integer in rupees. The user can lower the effective budget for one cart. The profile cap always applies.

### Connect an assistant

Use Streamable HTTP at `https://twiggy-genie-mcp.pages.dev/mcp`. Set the HTTP header `Authorization: Bearer <token>`. The web app also has **Connect an AI assistant** with a connection check and a separate test-token generator. A signed-in user can create a one-hour personal token that shares their cart across clients. A new personal token revokes the old one. Keep tokens out of Git, logs and screenshots.

Use this configuration in a local Cursor MCP settings file. Replace the placeholder privately.

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-mcp.pages.dev/mcp",
      "headers": { "Authorization": "Bearer REPLACE_LOCALLY" }
    }
  }
}
```

The Inspector CLI can list the tools using the same temporary PowerShell token.

```powershell
npx --yes @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header "Authorization: Bearer $token" --method tools/list
```

### Tool contract

Each tool has a JSON input schema and output schema. Read `tools/list` for the exact contract. Successful calls return both a text JSON representation and `structuredContent`. A failed tool returns `isError: true` and a JSON error code in its text block. An absent or invalid bearer token returns HTTP 401. The endpoint uses stateless JSON POST responses. GET and DELETE have no session to manage and return 405 with valid auth.

| Tool | Example arguments | Effect |
| --- | --- | --- |
| search_restaurants | `{"query":"paneer","min_spice":4,"max_price":299,"max_eta_minutes":30,"min_rating":4}` | Returns compatible open restaurants, each with up to five matches. |
| get_menu | `{"restaurant_id":"r001"}` | Returns the full compatible menu and each dish's ETA. |
| add_to_cart | `{"dish_id":"r001-d01","quantity":1}` | Adds a line. Use `mode: "set"` with quantity 0 to remove. Use `mode: "swap"` and `replace_dish_id` to replace atomically. |
| view_cart | `{}` | Shows restaurant, items, budget, total and ETA. |
| preview_order | `{}` | Returns a fresh `confirmation_id`, expiry, address and full cart. |
| place_order | `{"confirmation_id":"FROM_PREVIEW"}` | Requires approval of the current preview. See the second step below. |
| track_order | `{"order_id":"FROM_PLACEMENT"}` | Shows current status. Omitting the ID selects the latest order. |
| cancel_order | `{"order_id":"FROM_PLACEMENT"}` | Cancels an owned order in PLACED or ACCEPTED. |

A client must display the preview and wait for explicit approval. IDs expire after five minutes and become invalid on cart edits, a new preview, profile changes or successful checkout. Above ₹2,000 the first placement attempt returns `placed: false`, `SECOND_CONFIRMATION_REQUIRED` and a new `second_confirmation_id`. Ask the user again, then send both IDs to `place_order`. A boolean cannot satisfy this challenge. Use the same client channel for preview and placement.

### Commerce routes

| Method and path | Purpose |
| --- | --- |
| POST /api/auth/signup, /api/auth/login | Email and password of 10–128 characters. The browser receives an HttpOnly cookie. |
| POST /api/auth/guest, /api/auth/logout | Start or invalidate a browser session. |
| POST or DELETE /api/auth/token | Issue or revoke a personal bearer token from a signed-in browser. |
| GET or PUT /api/profile | Read or replace the profile. Optional paired lat/lon override the city anchor. |
| GET /api/restaurants, /api/restaurants/{id}/menu | Search or list menu items using tool filters as query parameters. |
| GET, POST or DELETE /api/cart | Read, mutate or clear the cart. |
| POST /api/orders/preview, POST /api/orders | Preview then place using the same fields as MCP. |
| GET /api/orders, GET /api/orders/{id} | List or track owned orders. |
| POST /api/orders/{id}/cancel | Cancel an eligible order. |
| GET /api/orders/{id}/events | Stream status changes using SSE. |
| POST /api/chat | Send `{"message":"order a dosa"}` and read tool, result, delta, done or failure events. |

## Evaluation results

The organiser files were unavailable. This project uses **120 synthetic restaurants, 3,000 synthetic dishes and 40 independently written scenarios**. These results describe the included fixtures only. They do not establish a score on the organiser’s samples or hidden tests.

| HTTP run | Task success | Constraint violations | Mean tool calls per task | Mean latency | p95 | Model API cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Local initial | 38/40 | 0 | 3.88 | 182.63 ms | 305 ms | US$0 |
| Local after fixes | 40/40 | 0 | 3.80 | 198 ms | 343 ms | US$0 |
| Public URL | 40/40 | 0 | 3.80 | 1,787.25 ms | 3,748 ms | US$0 |

The runner creates a user per scenario, streams every turn over HTTP, then queries the saved cart and order history. Assertions cover task outcome, diet, allergens, declared price and ETA limits, approvals and unexpected placement. It counts distinct violation categories within each case. The measured interval includes all chat turns and streaming pauses, excluding user creation and the final audit read. No external language model runs. Hosting, network and browser voice costs are outside this metric.

Reproduce with `npm run eval`. [Scenarios](eval/intents.json), [baseline](eval/baseline.json), [local results](eval/results.json), [hosted results](eval/hosted.json) and [grading logic](eval/run.mjs) are included. For remote measurements run the following in PowerShell. This creates synthetic users and simulated orders on the selected deployment.

```powershell
$env:BASE_URL = $base
$env:EVAL_OUT = 'eval/remote-results.json'
npm run smoke
node tests/live.mjs
npm run eval
Remove-Item Env:BASE_URL, Env:EVAL_OUT
```

The live test takes roughly one minute to observe all status changes. It also tests cross-user isolation and competing confirmations. The ordinary test suite uses a controlled clock.

## Scope and limitations

Genie uses a small in-process language classifier, a catalogue vocabulary, and an explicit conversation state machine. No hosted LLM key is required. The dialogue is domain-specific and supports common English and selected Hinglish phrases. Compound requests, unfamiliar spellings, or unsupported restrictions can require clarification. The simulator trusts synthetic ingredient flags and does not model kitchen cross-contact. The default distance uses a city neighbourhood, with no paid geocoding. Taxes and delivery fees are zero. Each cart uses one kitchen.

The public demo is for evaluation. Use fictional contact and delivery details. Records persist in the demo database. It does not implement email verification, password recovery, payment processing or a production retention policy. A third-party MCP client controls its own consent UI. The server enforces valid challenges and ownership, but cannot prove that an arbitrary caller actually showed a human the preview.

## Engineering

[ARCHITECTURE.md](ARCHITECTURE.md) describes the persistence and policy boundaries. [WALKTHROUGH.md](WALKTHROUGH.md) covers the 20-minute demonstration. The project uses Node.js, SQLite locally, D1 when hosted, Zod, esbuild, the official MCP client for integration testing, Lucide, DM Sans and Manrope. The UI artwork and the fictional catalogue were created for this demo. AI assisted implementation and test design.

Local and public integration checks used MCP Inspector CLI 2.20.0 for tool discovery and a view_cart call. The automated integration suite covers the full eight-tool round trip.

## Publishing an extracted submission

The optional helper requires Git and GitHub CLI. From a fresh archive extraction, review `submission-files.json`, then run `node scripts/publish-github.mjs --public` to create a **new public GitHub repository** named `twiggy-genie` under the authenticated account. It stages only the listed source files and uses your GitHub no-reply email. It will stop if the working folder already has Git history. On an existing clone, use the normal Git workflow instead.
