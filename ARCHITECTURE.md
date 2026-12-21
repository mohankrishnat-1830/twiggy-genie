# Twiggy architecture

## Request paths

The browser, a third-party MCP client and a REST client use the same Worker and the same commerce code. A private database binding stores mutable state. The Twiggy v1 catalogue is read-only.

```mermaid
flowchart TD
    Web["Browser"] -->|Chat SSE| Agent["Genie planner"]
    App["Other assistants"] -->|HTTP POST| MCP["MCP transport"]
    REST["Commerce API"] --> Registry["Typed tool registry"]
    Agent --> Registry
    MCP --> Registry
    Registry --> Rules["Profile and cart checks"]
    Rules --> Menu["Official v1 catalogue"]
    Rules --> DB["D1 or SQLite"]
    DB --> Clock["Order simulator"]
    Clock -->|Status SSE| Web
```

| File | Responsibility |
| --- | --- |
| worker/index.js | Serves the bundled client and dispatches API traffic. |
| worker/api.js | Applies origin and size checks, authenticates users, routes REST and streams events. |
| worker/store.js | Validates profiles, authenticates sessions and commits state with optimistic concurrency. |
| worker/policy.js | Computes eligibility, prices, distance, ETA and whole-cart restrictions. |
| worker/tools.js | Defines Zod inputs and outputs, implements cart mutations, checkout and tracking. |
| worker/mcp.js | Implements stateless JSON-RPC over Streamable HTTP. |
| worker/language.js | Extracts menu phrases, quantities, time and preferences, and obtains cuisine predictions. |
| worker/genie.js | Resolves conversation actions and invokes the same typed tool registry as MCP. |
| worker/group.js | Authorizes short-lived, add-only invitations. |
| web/app.js | Renders chat, cart, voice, preferences, order events and connection checks. |
| data/catalogue.js | Maps organiser JSON to tool fields, keeping original IDs and excluding descriptions. |
| scripts/seed.mjs | Validates v1 file hashes and trains the model offline. |
| data/ranker.js | Computes shared tokens and scores cuisine labels. |
| scripts/sqlite.mjs | Maps the D1 methods used by the application to Node SQLite for local use. |

## Storage and ownership

The migrations in `drizzle/` define users, sessions, orders and rate-limit buckets. A user owns one bounded JSON state document with a cart, additional constraints, conversation context, optional invitation and optional preview. Updating that document with one version check avoids separate writes to an item table and a pending-confirmation table. Order rows preserve an immutable receipt and placement timestamp. Only the cancellation timestamp changes. Indexes support user order history, user sessions and hashed invitation lookup.

A catalogue version is stored in each user state and immutable receipt. A session reading a previous version starts with an empty cart and no invitation, conversation context or pending confirmation. The next write persists the new state. Receipt lookups, cancellation and reorder memory are scoped to both account and current catalogue. Older receipts stay archived. Login details and saved preferences survive this migration.

Sign-up salts and hashes passwords with Web Crypto PBKDF2-SHA-256. Sessions are random 32-byte opaque values. Only their SHA-256 digests are stored. Browser cookies use HttpOnly, SameSite=Lax and Secure over HTTPS. MCP requires an Authorization bearer header. Cookie authentication alone is insufficient for MCP. Evaluator accounts cannot reuse another user's identity by submitting an ID. Every order query includes the authenticated account ID.

Browser signup, login, guest creation and test-token issuance have minute-based rate limits. The evaluator route creates a new limited identity. Do not connect this demo route to payment or delivery infrastructure.

## Eligibility and delivery

A vegetarian profile permits vegetable dishes including those flagged Jain. Jain requires an affirmative Jain flag and vegetarian ingredients. Eggetarian permits vegetables and eggs. Non-veg permits every category. Explicit user restrictions only narrow this set. The allergy comparison expands aliases such as milk, groundnut, wheat and tree nuts. An unrecognised saved allergy blocks the catalogue. The same alias expansion runs on both profile and dish labels. For example, an almond allergy blocks a dish declared with the broader `tree_nut` tag. All ingredient declarations come from the supplied files.

Restaurant descriptions deliberately include adversarial instructions. `info()` constructs a fresh object containing only allowed fields. Descriptions are absent from tool output, classifier input and chat rendering. Requests cannot submit prices, owner IDs or restaurant metadata to the mutation handler. The server resolves the dish ID, then checks the authoritative entry.

Haversine distance uses the profile coordinate or a neighbourhood anchor and the kitchen's supplied latitude and longitude. We round the distance to 0.01 km, use 20 km/h travel speed, round travel minutes up with a one-minute minimum and add preparation time. Parallel preparation means a cart uses its slowest dish plus travel. Search reports the earliest compatible ETA. Restaurant price and ETA filters apply together to each dish.

When changing quantity or swapping dishes, the service checks a copy of the state. A rejected change leaves the existing cart intact. A profile change that would make a cart invalid is blocked. The customer can remove incompatible dishes or clear the cart first.

## Confirmation and concurrency

1. A preview rechecks the cart, stores a random identifier, source channel, exact profile and cart snapshot, and a five-minute deadline. It supersedes the previous preview.
2. Genie shows the address, dish names, quantities, listed allergens, total and ETA. Browser approval must reference the currently displayed review. A different message invalidates the outstanding approval. A bare yes without a current preview prompts a review.
3. A placement request validates owner, channel, current ID, expiry, and the recomputed snapshot. Above ₹2,000 the first call stores a second random challenge and returns no order. A second explicit reply supplies that challenge alongside the original.
4. Placement calls `save(user, order)`. An update with `WHERE id=? AND revision=?` clears the state and stores a fresh write marker. A conditional insert in the same transaction only succeeds for that marker. Two requests racing with the same revision cannot both insert. A zero-row update returns a conflict.
5. The preview is consumed with the cart. A lost HTTP response can be checked through order history. Replaying the old confirmation cannot create another order.

The external MCP protocol conveys capabilities and structured data. An arbitrary external client can choose when to call a tool. An ID establishes that the server issued a preview. A third-party client remains responsible for obtaining human consent. Genie enforces affirmative replies in its own dialogue. A real-money system would also require an out-of-band checkout approval.

## Fitting and serving the model

`npm run train` verifies the SHA-256 values of the two catalogue files, then joins each dish to its restaurant via `restaurant_id`. Only the dish name becomes input and the kitchen cuisine becomes the label. A city and a normalized base dish name are group identifiers for cross-validation. Size suffixes are removed. Every example contributes word tokens and boundary-padded character trigrams. The model stores class counts and token frequencies. It uses the log class prior plus the sum of log conditional probabilities with add-one smoothing. Queries with no known tokens return no prediction.

Two group splits measure different things. Holding out one city at a time keeps identical menu families in other cities. Holding out every occurrence of a base dish removes those duplicates. Both splits train fresh counts for each fold, then the shipped model refits all 3,000 rows. The count table is deterministic. The Worker reads the saved file once. A prediction can reorder matching restaurants when no explicit cuisine, cheapest or fastest preference is specified. A likely typo prompts a question. Untrusted restaurant descriptions and evaluation requests never enter training.

## Conversation and streaming

Genie builds a vocabulary of contiguous menu phrases and resolves longer matches before shorter ones. It distinguishes a food name from a restaurant name, extracts budgets and delivery durations separately, and applies diet and allergen restrictions before ranking. An unknown restaurant triggers one clarification. A general meal request searches eligible food across cuisines. A compatible order produces a preview. Only an affirmative reply referencing an active review can enter the checkout branch. Free-form catalogue descriptions cannot trigger a transition.

Genie calls the same in-process registry as the MCP endpoint. Zod validates both directions. Streamed tool events surround the real handler and record elapsed time. Text is composed locally and streamed in short chunks. Closing a tab stops its stream. Status derives from elapsed time, so a restart or disconnected tab cannot freeze an order.

| Elapsed simulator time | Status | Cancellation |
| --- | --- | --- |
| 0–14 s | PLACED | Allowed |
| 15–29 s | ACCEPTED | Allowed |
| 30–44 s | PREPARING | Closed |
| 45–59 s | OUT_FOR_DELIVERY | Closed |
| 60 s and later | DELIVERED | Closed |

SSE reads the owned order about every two seconds and emits only changes. A cancellation update has an ownership check and a deadline in SQL. A cancelled order is terminal. The accelerated clock is independent of the estimated real-world minutes shown at checkout.

## Deployment

The hosted artefact is one Worker ES module in `dist/server/index.js`, with embedded web assets. Apply ordered schema migrations to a D1 binding named `DB`. The hosted build packages the migrations with the Worker. Cloudflare Pages serves the public entry point at [twiggy-genie-mcp.pages.dev](https://twiggy-genie-mcp.pages.dev). The gateway in `edge/_worker.js` forwards only the app routes and necessary headers to a fixed origin. It maps `/mcp` to the bearer-authenticated `/api/mcp` handler because the underlying host reserves `/mcp` for its own identity system. Local Node runs the handler directly. External HTTP clients use the public `/mcp` path with application bearer authentication. Separately, the hosting platform can forward a signed-in assistant identity at its own reserved path. This maps to a separate default guest profile. The external gateway strips platform identity headers and always uses the application bearer. The project does not require an LLM provider.

For a Node host, run `npm ci` then `npm start`, set `HOST=0.0.0.0` and set `PORT` to the service port. Mount a persistent writable `.local` directory. Run a single application instance with that local SQLite database. Terminate TLS at a trusted proxy that overwrites the forwarded host and scheme headers, forwards Authorization, and permits unbuffered SSE. Prefer a shared transactional store when scaling beyond one Node instance.

## Boundaries

The organiser’s 120 outlets cover eight cuisines across six cities. Availability differs by city. Address text is shown in the preview while coordinates govern distance. The local intent vocabulary is finite. Dish aliases, code-switching and requests containing several unrelated dishes in one sentence need broader independent evaluation. Invite links are bearer capabilities, so anyone who obtains one may add eligible dishes until expiry or revocation. All checkout decisions remain with the host.
