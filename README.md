# Twiggy Genie

Order a simulated meal using chat or an MCP client. The same eight tool handlers serve both paths. All prices are in INR. The app uses the India AI Open Round 2 Twiggy Genie v1 dataset and simulates delivery. No order reaches a restaurant and no payment is collected.

[Open Genie](https://twiggy-genie-mcp.pages.dev) · [Architecture](ARCHITECTURE.md) · [Walkthrough](WALKTHROUGH.md) · [Copyright and licence](LICENSE)

## Try it

1. Use the default guest cart, or select **Sign in** and **Create account** to save an order history. Use sample details only.
2. Choose **Edit** to set your city, address, diet, allergens and maximum order total.
3. Try “Order the cheapest paneer”, “Make it two”, then “Swap the paneer for something less spicy”. Ask for changes before saying “yes”.
4. Watch the trace under Genie and the order status in chat. The simulator advances every 15 seconds. Cancellation closes when preparation starts.
5. Try “My usual” after a single-dish order. “Surprise me” uses Indian local time. Try “Mujhe ek masala dosa chahiye” followed by “haan”.

Selecting the microphone captures a transcript for review. Press send after checking it. The speaker button reads a reply aloud. Browser support and permissions vary. Speech recognition may send audio to the browser vendor. Use text if you prefer.

For a group order, add a dish, select **Invite friends to add dishes** and share the generated link privately. It expires after 30 minutes. Anyone with the link can add eligible items until you turn sharing off, clear the cart or place the order. The link grants no authority to check out. Friends joining in a new browser start on a vegetarian guest profile.

## Run on Windows, macOS or Linux

These setup instructions are for the owner and authorised users. Anyone can try the [hosted demo](https://twiggy-genie-mcp.pages.dev).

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
npm run train
npm run ranker:compare
npm run ranker:bench
```

The tests, smoke test and evaluations create their own isolated HTTP listener and in-memory database by default. The smoke test uses the official TypeScript SDK client. The Worker reads the supplied JSON directly. The seed command verifies both file hashes, ID ranges, relationships and the 25 dishes per kitchen. The trained model is committed, so startup needs no training step.

## Official catalogue and training

The [restaurant file](data/restaurants.json) and [dish file](data/dishes.json) are the original JSON entries from `dataset-twiggy_genie_v1.zip`. There are 120 restaurants, 111 open, in six cities with 3,000 dishes across eight cuisines. IDs stay unchanged. For a Bengaluru vegetarian with a ₹500 cap, `get_menu` on `R001` includes `D0001`, Mysore Masala Dosa for ₹343. The closed flag takes precedence over displayed hours. [Health](https://twiggy-genie-mcp.pages.dev/api/health) exposes the catalogue version and counts.

### Cuisine ranker

The local candidate uses **TF-IDF nearest centroids** with words and character sequences of length 2, 3 and 4. It gives each of the 46 distinct base names equal influence within its cuisine. Size variants share a name. The model only uses dish names and their restaurant cuisine labels. No generated examples, restaurant descriptions, organiser requests or external LLMs enter training. A cuisine hint can reorder eligible matches and help suggest a spelling correction. All eligibility and checkout rules still run in the commerce layer.

`npm run train` verifies the official inputs, evaluates the fixed model on raw held-out names and refits [the saved weights](data/model.json). `npm run ranker:compare` regenerates [the comparison](eval/ranker.json), including nested validation. It fits thousands of small models and can take a few minutes. `npm run ranker:bench` measures the current implementations locally.

### Results on 22 December 2026

**City holdout** gave 3,000/3,000 for every candidate over six folds. Every held-out name still appeared in a training city. **Family holdout** removes all rows of a base name across all cities, one family per fold. The accuracy below weights rows as in the December 21 baseline. The family count gives each of the 46 names one vote. Both views include whole words. The character column gives the lengths of boundary-padded character sequences.

| Classifier | Characters | Correct rows | Accuracy | Families correct | Known name p50 / p95 (µs) | Held-out family p50 / p95 (µs) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original multinomial Bayes | 3 | 1,288 | 42.93% | 19 | 6.28 / 21.17 | 6.26 / 24.19 |
| Family-balanced Bayes | 3 | 1,195 | 39.83% | 18 | 6.75 / 18.29 | 6.79 / 23.18 |
| Family-balanced Bayes | 2–4 | 1,086 | 36.20% | 17 | 17.32 / 126.03 | 19.33 / 168.57 |
| TF-IDF nearest centroid | 3 | 1,270 | 42.33% | 19 | 1.76 / 4.48 | 3.73 / 15.53 |
| **TF-IDF nearest centroid** | **2–4** | **1,335** | **44.50%** | **20** | **3.58 / 9.34** | **8.50 / 39.98** |
| TF-IDF nearest neighbour | 3 | 1,129 | 37.63% | 17 | 8.20 / 36.20 | 11.10 / 48.55 |
| TF-IDF nearest neighbour | 2–4 | 1,129 | 37.63% | 17 | 17.53 / 123.20 | 31.17 / 329.61 |
| TF-IDF ridge | 3 | 1,257 | 41.90% | 19 | 7.79 / 27.88 | 11.37 / 50.38 |
| TF-IDF ridge | 2–4 | 1,026 | 34.20% | 16 | 18.97 / 137.19 | 33.55 / 345.43 |

The highest fixed score improved by **47 rows, or 1.57 percentage points**. Butter Chicken and Veg Manchurian became correct. Vada Pav went from Street Food to South Indian when its entire family was withheld. Both models got 18 families right and missed 25. All 46 families are known to the fully fitted model.

**Selection uncertainty matters.** The table is a development comparison. In a separate nested calculation, each outer fold chose its model using only inner family holdouts of the training partition. This procedure scored **1,133/3,000 (37.77%)**, or 17/46 families, and 100% on city holdout. The wide centroid won 32 of 46 inner contests, the original Bayes model won 11 and trigram ridge won three. With only 46 independent name groups, the fixed winner's small lead is weak evidence for unseen menus. An independent set of new official dish families would be needed to confirm it.

Timings use Node 24.24.0 on Linux x64. Each model and condition ran two warm-up passes and six measured passes over the same 3,000 official names, alternating model order. The 18,000 calls per condition include normalization and scoring. They exclude fitting, model loading, HTTP and chat. The centroid caches spelling fragments of training words only. New words cost more to process. Timings vary with host load.

Accounts and profile preferences survive the catalogue change. The old carts, shared links and pending approvals expire at this boundary. Older receipts stay outside active history and reorder suggestions.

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
| get_menu | `{"restaurant_id":"R001"}` | Returns the full compatible menu and each dish's ETA. |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Adds a line. Use `mode: "set"` with quantity 0 to remove. Use `mode: "swap"` and `replace_dish_id` to replace atomically. |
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

The [40 organiser intents](eval/intents.json) are unchanged. These are regression measurements. The initial result used the original planner on v1 after mapping the fields. Testing revealed that a lunch or dinner request was being restricted to thali and an absent restaurant could silently produce different suggestions. Broader meal search and a single clarification for unknown kitchens fixed those seven cases.

| HTTP run | Task success | Constraint violations | Mean tool calls per task | Mean latency | p95 | Model API cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Local initial | 28/40 | 0 | 1.90 | 133.75 ms | 218 ms | US$0 |
| Local after fixes | 35/40 | 0 | 2.35 | 144.50 ms | 223 ms | US$0 |
| Public URL | 35/40 | 0 | 2.35 | 708.27 ms | 1,275 ms | US$0 |

A paired local replay on 22 December compared commit `93106a2` to the fixed centroid. Both scored 35/40 with zero constraint violations, 2.35 tool calls per task and zero model API fees. All 40 responses, dish choices, outcomes and call counts matched after omitting timing. Mean / p95 task latency was 417.95 / 1,275 ms before and 397.73 / 1,580 ms after. This single run includes simulated streaming delays and cannot establish an end-to-end speedup. The public URL row above describes the earlier deployment.

A separate check compared the 135 recognized menu phrases in both versions. Only the ranking hints for “chicken” and “egg” changed. For these two queries across six cities, 8 of 12 default previews differed. All 24 explicit cheapest or fastest choices matched. These probes used a non-vegetarian profile with a ₹800 budget and stopped at the preview. For example, “Order egg” in Mumbai changed from Egg Biryani at ₹184 to Egg Fried Rice at ₹286. The higher price is one reason to keep confirmation mandatory.

Five requests remain unfulfilled. Case 5 asks for ten paneer biryanis in Pune under a ₹400 profile cap. Cases 15 and 29 request chicken biryani in Delhi and Pune. Cases 20 and 34 request desserts in Mumbai and Hyderabad. These cities have no open menu for the respective requests. Genie keeps the cart empty and offers to revise the request. Those five cases receive no success credit. The high-value flow is tested separately with 12 paneer biryanis in Mumbai and a ₹5,000 cap.

The runner creates a fresh profile per case, reads streamed turns and audits persisted carts and orders against source JSON. It sends “yes” only after a real review for cases testing approval. It measures summed chat latency per task, including stream pauses, excluding token creation and audit reads. Three tasks run concurrently. Tool counts come from chat traces. Model API fees are zero. Hosting, browser voice and network costs are excluded. Set `STRICT=1` to fail on any unfulfilled case. By default errors, constraint violations and unexplained misses fail the run. The sample metrics do not predict hidden scores.

Reproduce with `npm run eval`. [Scenarios](eval/intents.json), [baseline](eval/baseline.json), [local results](eval/results.json), [hosted results](eval/hosted.json) and [grading logic](eval/run.mjs) are included. For remote measurements run the following in PowerShell. This creates test users and simulated orders on the selected deployment.

```powershell
$env:BASE_URL = $base
$env:EVAL_OUT = 'eval/remote-results.json'
npm run smoke
node tests/catalogue.mjs
node tests/live.mjs
npm run eval
Remove-Item Env:BASE_URL, Env:EVAL_OUT
```

The catalogue check compares all 120 restaurant records and 3,000 dishes to HTTP responses and ensures descriptions are omitted. The live test takes roughly one minute to observe all status changes. It also tests cross-user isolation and competing confirmations. The ordinary test suite uses a controlled clock.

## Scope and limitations

Genie uses a local cuisine ranker, a catalogue vocabulary, and an explicit conversation state machine. No hosted LLM key is required. The dialogue is domain-specific and supports common English and selected Hinglish phrases. Compound requests, unfamiliar spellings, or unsupported restrictions can require clarification. The simulator trusts the organiser’s ingredient flags and does not model kitchen cross-contact. The default distance uses a city neighbourhood, with no paid geocoding. Taxes and delivery fees are zero. Each cart uses one kitchen.

The public demo is for evaluation. Use fictional contact and delivery details. Records persist in the demo database. It does not implement email verification, password recovery, payment processing or a production retention policy. A third-party MCP client controls its own consent UI. The server enforces valid challenges and ownership, but cannot prove that an arbitrary caller actually showed a human the preview.

## Engineering

[ARCHITECTURE.md](ARCHITECTURE.md) describes the persistence and policy boundaries. [WALKTHROUGH.md](WALKTHROUGH.md) covers the 20-minute demonstration. The project uses Node.js, SQLite locally, D1 when hosted, Zod, esbuild, the official MCP client for integration testing, Lucide, DM Sans and Manrope. The UI illustrations are decorative. The catalogue and sample requests are from India AI Open Round 2. AI assisted implementation and test design.

The official MCP SDK smoke test exercises all eight tools, invalid approval IDs and replay protection.

## Publishing an extracted submission (owner only)

The optional helper requires Git and GitHub CLI. From a fresh archive extraction, review `submission-files.json`, then run `node scripts/publish-github.mjs --public` to create a **new public GitHub repository** named `twiggy-genie` under the authenticated account. It stages only the listed source files and uses your GitHub no-reply email. It will stop if the working folder already has Git history. On an existing clone, use the normal Git workflow instead.

## Copyright and licence

**© 2026 Mohan Krishna T. All rights reserved.**

The [project terms](LICENSE) cover the original code, documentation and other original work owned by Mohan Krishna T. Reusing, modifying, redistributing or deploying that work requires prior written permission, except where applicable law, platform terms or a separate agreement allow it.

The India AI Open Round 2 data and sample requests, software dependencies, icons and fonts have separate terms. See the [third-party notices](THIRD_PARTY_NOTICES.txt).
