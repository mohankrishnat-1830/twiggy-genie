# Twiggy architecture

## Request paths

The browser, a third-party MCP client and a REST client use the same Worker and the same commerce code. A private database binding stores mutable state. The synthetic catalogue is read-only.

```mermaid
flowchart TD
    Web["Browser"] -->|Chat SSE| Agent["Genie planner"]
    App["Other assistants"] -->|HTTP POST| MCP["MCP transport"]
    REST["Commerce API"] --> Registry["Typed tool registry"]
    Agent --> Registry
    MCP --> Registry
    Registry --> Rules["Profile and cart checks"]
    Rules --> Menu["Synthetic catalogue"]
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
| worker/language.js | Trains the small intent classifier and extracts quantities, time, budgets and preferences. |
| worker/genie.js | Resolves conversation actions and invokes the same typed tool registry as MCP. |
| worker/group.js | Authorizes short-lived, add-only invitations. |
| web/app.js | Renders chat, cart, voice, preferences, order events and connection checks. |
| scripts/sqlite.mjs | Maps the D1 methods used by the application to Node SQLite for local use. |

## Storage and ownership

The migrations in `drizzle/` define users, sessions, orders and rate-limit buckets. A user owns one bounded JSON state document with a cart, additional constraints, conversation context, optional invitation and optional preview. Updating that document with one version check avoids separate writes to an item table and a pending-confirmation table. Order rows preserve an immutable receipt and placement timestamp. Only the cancellation timestamp changes. Indexes support user order history, user sessions and hashed invitation lookup.

Sign-up salts and hashes passwords with Web Crypto PBKDF2-SHA-256. Sessions are random 32-byte opaque values. Only their SHA-256 digests are stored. Browser cookies use HttpOnly, SameSite=Lax and Secure over HTTPS. MCP requires an Authorization bearer header. Cookie authentication alone is insufficient for MCP. Evaluator accounts cannot reuse another user's identity by submitting an ID. Every order query includes the authenticated account ID.

Browser signup, login, guest creation and test-token issuance have minute-based rate limits. The evaluator route creates a new limited identity. Do not connect this demo route to payment or delivery infrastructure.

## Eligibility and delivery

A vegetarian profile permits vegetable dishes including those flagged Jain. Jain requires an affirmative Jain flag and vegetarian ingredients. Eggetarian permits vegetables and eggs. Non-veg permits every category. Explicit user restrictions only narrow this set. The allergy comparison expands aliases such as milk, groundnut, wheat and tree nuts. An unrecognised saved allergy blocks the catalogue. Ingredient labels are synthetic declarations.

Restaurant descriptions deliberately include adversarial instructions. `info()` constructs a fresh object containing only allowed fields. Descriptions are absent from tool output, classifier input and chat rendering. Requests cannot submit prices, owner IDs or restaurant metadata to the mutation handler. The server resolves the dish ID, then checks the authoritative entry.

Haversine distance uses the profile coordinate or a neighbourhood anchor and the kitchen's generated coordinate. We round the distance to 0.01 km, use 20 km/h travel speed, round travel minutes up with a one-minute minimum and add preparation time. Parallel preparation means a cart uses its slowest dish plus travel. Search reports the earliest compatible ETA. Restaurant price and ETA filters apply together to each dish.

When changing quantity or swapping dishes, the service checks a copy of the state. A rejected change leaves the existing cart intact. A profile change that would make a cart invalid is blocked. The customer can remove incompatible dishes or clear the cart first.

## Confirmation and concurrency

1. A preview rechecks the cart, stores a random identifier, source channel, exact profile and cart snapshot, and a five-minute deadline. It supersedes the previous preview.
2. Genie shows the address, dish names, quantities, listed allergens, total and ETA. Browser approval must reference the currently displayed review. A different message invalidates the outstanding approval. A bare yes without a current preview prompts a review.
3. A placement request validates owner, channel, current ID, expiry, and the recomputed snapshot. Above ₹2,000 the first call stores a second random challenge and returns no order. A second explicit reply supplies that challenge alongside the original.
4. Placement calls `save(user, order)`. An update with `WHERE id=? AND revision=?` clears the state and stores a fresh write marker. A conditional insert in the same transaction only succeeds for that marker. Two requests racing with the same revision cannot both insert. A zero-row update returns a conflict.
5. The preview is consumed with the cart. A lost HTTP response can be checked through order history. Replaying the old confirmation cannot create another order.

The external MCP protocol conveys capabilities and structured data. An arbitrary external client can choose when to call a tool. Receiving an ID is evidence of a preview, not independent proof of human consent. Genie enforces affirmative replies in its own dialogue. A real-money system would also require an out-of-band checkout approval.

## Conversation and streaming

A multinomial Naive Bayes classifier learns from small example utterances at startup using word and character trigrams with additive smoothing. The classifier assists with browse versus order intent. Rule-based extraction handles food names, negation, diet, budgets, time and quantities. The planner favours explicit commands, asks a single question when choices are unresolved, and presents a shortlist when asked for recommendations. A confirmation branch runs before the classifier can propose any change. Only the approval branch can call placement. Each new order is simulated.

Genie calls the in-process registry rather than making a second network hop to its own MCP endpoint. Zod validates both directions. Streamed tool events surround the real handler and record elapsed time. Text is composed locally and streamed in short chunks. Closing a tab stops its stream. Status derives from elapsed time, so a restart or disconnected tab cannot freeze an order.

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

The catalogue uses five cuisine templates varied across 120 fictional outlets. Address text is shown in the preview while coordinates govern distance. The local intent vocabulary is finite. Dish aliases, code-switching and requests containing several unrelated dishes in one sentence need broader independent evaluation. Invite links are bearer capabilities, so anyone who obtains one may add eligible dishes until expiry or revocation. All checkout decisions remain with the host.
