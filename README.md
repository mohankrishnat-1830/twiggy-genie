# Twiggy Genie

Order a simulated meal using chat or an MCP client. The same eight tool handlers serve both paths. All prices are in INR. The app uses the India AI Open Round 2 Twiggy Genie v1 dataset and simulates delivery. No order reaches a restaurant and no payment is collected.

[Open Genie](https://twiggy-genie-mcp.pages.dev) · [Architecture](ARCHITECTURE.md) · [Copyright and licence](LICENSE)

**For reviewers** · [Test logins](#test-logins) · [Setup](#run-on-windows-macos-or-linux) · [Feature status](#feature-status) · [Evaluator token](#get-an-evaluator-token) · [Results](#evaluation-results) · [AI usage log](#ai-usage-log)

## Test logins

| Access | How to start | What to check |
| --- | --- | --- |
| Guest | Open the [demo](https://twiggy-genie-mcp.pages.dev) in a new private browser session. No password or ChatGPT account is needed. | The empty cart starts in Bengaluru with a vegetarian profile, a ₹500 cap and no saved allergens. |
| Returning user | Select **Sign in → Create account**. Use a unique address such as `judge-<random-number>@example.test` with the placeholder replaced, and a fresh password of 10–128 characters. Choose **Account → Sign out**, then sign in again with those details. | Profile and order history belong to the account. The guest cart stays separate. |
| Automated evaluator | Call [POST /api/eval/token](#get-an-evaluator-token) once per profile. | Each response gives a new bearer token and empty cart. It expires in 24 hours. |

Use fictional details and a throwaway password. The demo retains account records. There is no shared account that exposes one reviewer’s address, cart or orders to another. The [browser test](tests/browser.mjs) creates random local credentials in memory and exercises signup and login without printing them.

## Feature status

This table describes the code in this checkout. The [evaluation section](#evaluation-results) identifies which build was tested on the public URL.

| Area | Working behaviour | How to verify |
| --- | --- | --- |
| M1 · Accounts | Guest, registration, login, profile, personal token revocation and account isolation | `npm test` and `npm run test:browser` |
| M2 · Commerce | Six cities, filtered menus, single-kitchen carts, distance-based ETA, closing rules and five delivery states | `node tests/catalogue.mjs` and `node tests/live.mjs` against a running server |
| M3 · MCP | Eight typed tools on `/mcp`, per-user bearer auth and single-use, expiring approvals | `npm run smoke` runs the official TypeScript client |
| M4 · Genie | Compare price, ETA and rating, answer a clarification, select by number, edit quantity, swap and review before approval | [Conversation cases](tests/dialogue.test.mjs) |
| M5 · Guardrails | Diet and ingredient checks, total cap, an extra approval over ₹2,000, injection-resistant catalogue loading and checkout holds | [Commerce and consent tests](tests/core.test.mjs) |
| M6 · Evaluation | All 40 organiser requests run through HTTP and include persisted-cart checks | `npm run eval` |
| G1–G3 | Streaming text and tool trace, reordering when the last non-cancelled order had one dish, and live order status through SSE | Expand the trace, place a simulated order, watch status and ask for “my usual” |
| Bonus | Selected Hinglish phrases, add-only group links and suggestions by Indian local time | Try the examples below. The host controls checkout. |
| Optional voice | Speech input with transcript review and spoken replies in supporting browsers | Requires a supported browser and microphone permission. Audio quality and permissions are device-dependent. |

## Try it

1. Use the default guest cart, or select **Sign in** and **Create account** to save an order history. Use sample details only.
2. Choose **Edit** to set your city, address, diet, allergens and maximum order total.
3. Try “Order the cheapest paneer”, “Make it two”, then “Swap the paneer for something less spicy”. Ask for changes before saying “yes”.
4. Watch the trace under Genie and the order status in chat. The simulator advances every 15 seconds. Cancellation closes when preparation starts.
5. Try “My usual” after a single-dish order. “Surprise me” uses Indian local time. Try “Mujhe ek masala dosa chahiye” followed by “haan”.

For a comparison, try “Compare options under ₹300 in 30 minutes, no peanuts” and then “the fastest one”. Check the portion total, prep time, travel time and remaining budget on the preview. Try “Order five dosas under ₹450” in a fresh Bengaluru guest session to see the smaller quantity suggestion.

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

### Environment and checks

[.env.example](.env.example) is optional. `npm start` reads the process environment directly. To use a file in PowerShell, run `Copy-Item .env.example .env`, then `node --env-file=.env scripts/local.mjs`. On macOS or Linux use `cp .env.example .env` for the copy. Keep local overrides private.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `8787` | Local server interface and port |
| `BASE_URL` | Unset | Smoke, catalogue and eval start isolated servers. Live and browser tests expect an already running server on port 8787. A remote URL creates simulated records on that deployment. |
| `EVAL_OUT` | `eval/results.json` locally, `eval/remote-results.json` remotely | Write the JSON report elsewhere to retain a previous run. |
| `STRICT` | Unset | Use `1` to make every unsuccessful request fail the command, including unavailable food. |
| `CHROMIUM_PATH` | Playwright-managed Chromium | Optional path to an existing Chromium executable for browser tests. |

With `BASE_URL` unset, `npm run check` verifies the data, builds and validates the Worker, runs the tests and SDK client, checks every catalogue row and evaluates all 40 requests. The committed model is ready to serve. A D1 binding named `DB` is used by the hosted Worker. The local SQLite server needs no cloud credentials.

For browser checks, leave `npm start` running and open a second shell.

```powershell
npx playwright install chromium
npm run test:browser
node tests/live.mjs
```

The browser test uses fresh desktop and mobile contexts, checks the preview and declines the order. The separate live test places simulated orders to observe the one-minute lifecycle. To run individual checks or refit the model, use the following commands.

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

This checkout uses **TF-IDF nearest centroids** with words and character sequences of length 2, 3 and 4. It gives each of the 46 distinct base names equal influence within its cuisine. Size variants share a name. The model only uses dish names and their restaurant cuisine labels. No generated examples, restaurant descriptions, organiser requests or external LLMs enter training. A cuisine hint can reorder eligible matches and help suggest a spelling correction. All eligibility and checkout rules still run in the commerce layer.

`npm run train` verifies the official inputs, evaluates the fixed model on raw held-out names and refits [the saved weights](data/model.json). `npm run ranker:compare` regenerates [the comparison](eval/ranker.json), including nested validation. It fits thousands of small models and can take a few minutes. `npm run ranker:bench` measures the current implementations locally.

### Results on 22 December 2026

**City holdout** gave 3,000/3,000 for every candidate over six folds. Every held-out name still appeared in a training city. **Family holdout** removes all rows of a base name across all cities, one family per fold. The accuracy below weights rows as in the December 21 baseline. The family count gives each of the 46 names one vote. Both views include whole words. The character column gives the lengths of boundary-padded character sequences.

| Classifier | Characters | Correct rows | Accuracy | Families correct | Known name p50 / p95 (µs) | Held-out family p50 / p95 (µs) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original multinomial Bayes | 3 | 1,288 | 42.93% | 19 | 6.25 / 15.63 | 5.54 / 18.63 |
| Family-balanced Bayes | 3 | 1,195 | 39.83% | 18 | 6.49 / 17.22 | 5.39 / 15.95 |
| Family-balanced Bayes | 2–4 | 1,086 | 36.20% | 17 | 15.59 / 56.42 | 15.83 / 53.41 |
| TF-IDF nearest centroid | 3 | 1,270 | 42.33% | 19 | 1.69 / 4.35 | 3.07 / 10.49 |
| **TF-IDF nearest centroid** | **2–4** | **1,335** | **44.50%** | **20** | **3.26 / 7.44** | **7.73 / 33.63** |
| TF-IDF nearest neighbour | 3 | 1,129 | 37.63% | 17 | 7.91 / 22.68 | 8.67 / 31.75 |
| TF-IDF nearest neighbour | 2–4 | 1,129 | 37.63% | 17 | 18.52 / 116.85 | 27.32 / 209.88 |
| TF-IDF ridge | 3 | 1,257 | 41.90% | 19 | 8.29 / 28.62 | 9.91 / 46.78 |
| TF-IDF ridge | 2–4 | 1,026 | 34.20% | 16 | 20.06 / 101.51 | 27.2 / 203.96 |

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
| Public URL · 22 Dec, before these changes | 35/40 | 0 | 2.35 | 496.55 ms | 777 ms | US$0 |
| Public URL · v7, standalone | 35/40 | 0 | 2.42 | 376.68 ms | 653 ms | US$0 |
| Public URL · v7, during other checks | 35/40 | 0 | 2.42 | 592.67 ms | 1,640 ms | US$0 |
| Local · updated planner and centroid | 35/40 | 0 | 2.42 | 164.72 ms | 518 ms | US$0 |

We tested the public URL before and after deployment on **22 December 2026**. Both v7 runs returned the same decisions for all 40 tasks. The first ran alongside other checks, including the catalogue and order lifecycle. The [hosted report](eval/hosted.json) records the repeat run with the evaluation running alone. The timing varied enough that one faster run cannot establish a consistent speedup. Extra calls checked whether a smaller quantity would fit the budget.

**Additional regression tests.** This checkout passed all **62** tests, including the original 28, seven model tests and [27 added dialogue checks](tests/dialogue.test.mjs). Running the same 27 checks against `d9eba16` gave 5 passes. This checkout passed 27. These deliberately selected cases test edge conditions and new behaviour. They are separate from the 40 organiser requests and cannot predict hidden scores. The SDK client passed the eight named tools on the public deployment. The live catalogue check matched 120 restaurants and 3,000 dishes, and a simulated order went through all five stages. Private Chromium contexts exercised guest isolation on both desktop and mobile. The updated local build also passed account creation, login and comparison checks.

An earlier ranker-only check compared 135 recognized menu phrases across the original Bayes model and the centroid model. Only the ranking hints for “chicken” and “egg” changed. For these two queries across six cities, 8 of 12 default previews differed. All 24 explicit cheapest or fastest choices matched. These probes used a non-vegetarian profile with a ₹800 budget and stopped at the preview. For example, “Order egg” in Mumbai changed from Egg Biryani at ₹184 to Egg Fried Rice at ₹286. The higher price is one reason to keep confirmation mandatory.

Five requests remain unfulfilled. Case 5 asks for ten paneer biryanis in Pune under a ₹400 profile cap. Cases 15 and 29 request chicken biryani in Delhi and Pune. Cases 20 and 34 request desserts in Mumbai and Hyderabad. A direct check found zero matching dishes at open kitchens for each city and request. Genie keeps the cart empty and offers to revise the request. Those five cases receive no success credit. The high-value flow is tested separately with 12 paneer biryanis in Mumbai and a ₹5,000 cap.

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

## AI usage log

| Date | Assistance used | Verification and limits |
| --- | --- | --- |
| 21 Dec 2026 | ChatGPT and Codex assisted with the commerce backend, tool definitions, conversational planner, browser UI, tests and documentation. Image generation supplied the decorative food and Genie artwork. | The SDK client exercises the actual tool handlers. All prices and ingredient flags come from the official JSON. The pictures have no role in ranking or approval. |
| 21 Dec 2026 | AI-assisted work replaced the prototype catalogue and scenarios with the official Twiggy v1 inputs and built the initial cuisine classifier. | The current training path checks the two source digests. The evaluation runner separately checks the original intent file. Earlier prototype data remains in Git history only. |
| 22 Dec 2026 | Codex assisted with comparing nine lightweight classifiers, group-based validation and the TF-IDF implementation. | The model refit and comparison reproduce the checked-in files. The nested estimate and limits of only 46 dish families are reported above. |
| 22 Dec 2026 | Codex assisted with adversarial dialogue tests, checkout holds, Hinglish parsing, meal comparisons, browser tests, history scanning and the submission documentation. | The extra dialogue cases target known weaknesses. They are separate from the official score. Browser tests cover text interaction. Microphone capture and speech quality remain manual checks. |

No external LLM is called during matching, ordering or evaluation. The ₹ limits, allergen checks and confirmation logic are enforced by the application.

### Repository hygiene

Use a full clone and fetch all branches and tags to repeat the history scan. In the submission audit, Gitleaks 8.24.3 reported no findings across the fetched history. A second pass checked the 103 distinct file versions and 28 commit objects reachable from `d9eba16` and `0ef3810`. This is a point-in-time scan. Automated detection can miss secrets.

```sh
git fetch --all --tags
gitleaks git --redact=100 --log-opts="--all --full-history -m" .
```

Keep local databases, tokens, credentials and private overrides out of version control. The only environment file in the submission is the example template.

## Engineering

[ARCHITECTURE.md](ARCHITECTURE.md) describes the persistence and policy boundaries. The project uses Node.js, SQLite locally, D1 when hosted, Zod, esbuild, the official MCP client for integration testing, Lucide, DM Sans and Manrope. The browser tests use Playwright as a development dependency. The UI illustrations are decorative. The catalogue and sample requests are from India AI Open Round 2.

The official MCP SDK smoke test exercises all eight tools, invalid approval IDs and replay protection.

## Publishing an extracted submission (owner only)

The optional helper requires Git and GitHub CLI. From a fresh archive extraction, review `submission-files.json`, then run `node scripts/publish-github.mjs --public` to create a **new public GitHub repository** named `twiggy-genie` under the authenticated account. It stages only the listed source files and uses your GitHub no-reply email. It will stop if the working folder already has Git history. On an existing clone, use the normal Git workflow instead.

## Copyright and licence

**© 2026 Mohan Krishna T. All rights reserved.**

The [project terms](LICENSE) cover the original code, documentation and other original work owned by Mohan Krishna T. Reusing, modifying, redistributing or deploying that work requires prior written permission, except where applicable law, platform terms or a separate agreement allow it.

The India AI Open Round 2 data and sample requests, software dependencies, icons and fonts have separate terms. See the [third-party notices](THIRD_PARTY_NOTICES.txt).
