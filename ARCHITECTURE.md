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
| scripts/dataset.mjs | Checks v1 hashes, IDs, counts and joins dishes to their kitchen labels. |
| scripts/fit.mjs and scripts/seed.mjs | Group name variants and fit the sparse cuisine model offline. |
| scripts/classifiers.mjs and scripts/validation.mjs | Compare fixed classifiers and test the selection rule with nested group splits. |
| scripts/compare.mjs and scripts/benchmark.mjs | Write the accuracy report and measure warm per-call inference. |
| data/ranker.js | Computes shared tokens and scores cuisine labels. |
| scripts/sqlite.mjs | Maps the D1 methods used by the application to Node SQLite for local use. |

## Data model

The [migrations](drizzle/) create four application tables. The catalogue is a pair of verified, read-only JSON files. The diagram shows logical ownership, including the join between the two catalogue files.

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ ORDERS : places
    RESTAURANTS ||--|{ DISHES : offers
    USERS {
        text id PK
        text email UK
        text password
        text profile
        text state
        integer revision
        text last_write
        text group_hash UK
        integer created
    }
    SESSIONS {
        text digest PK
        text user_id FK
        integer expires
        integer personal
    }
    ORDERS {
        text id PK
        text user_id FK
        text receipt
        integer placed
        integer cancelled
    }
    RATE_LIMITS {
        text bucket PK
        integer count
        integer expires
    }
    RESTAURANTS {
        text id PK
        text city
        text cuisine
        boolean is_open
    }
    DISHES {
        text id PK
        text restaurant_id FK
        text name
        integer price
        integer prep_minutes
    }
```

- `users.profile` stores city, address, coordinates, diet, excluded allergens and default budget. Guest and evaluation users have no email or password. For registered users `password` stores a per-user salt and derived hash.
- `users.state` stores the catalogue version, dish IDs and quantities, cart limits, clarification context, optional group invitation hash and expiry, and the latest confirmation snapshot. A pending `hold` lets a user remove an incompatible line while checkout stays blocked.
- `sessions.digest` is the lookup key for an expiring session. The `personal` flag allows a user to revoke a personal MCP credential independently. `rate_limits` counts actions in minute buckets independently of account ownership.
- `orders.receipt` stores the catalogue version, address, city and a priced cart snapshot. The order simulator computes the status from timestamps on each read. A receipt retains the original names, quantities and prices.

## Design trade-offs

| Decision | Benefit | Cost or limit |
| --- | --- | --- |
| Call the same validated handlers from MCP, REST and chat | One enforcement point for eligibility, ownership and consent. Chat avoids an HTTP round trip per tool. | The planner runs in the Worker process. SDK tests separately cover the HTTP transport. |
| Store cart state on the user with a revision check | Cart changes and approval invalidation commit together. | Competing writers may get a conflict and must refresh. One account has one active cart. |
| Fit a compact local classifier and parse ordering actions in code | Reproducible ranking without an external model call. Eligibility checks run before ranking. | The vocabulary is finite and only 46 independent dish families inform the model. |
| Compare three sorted searches | A fast or cheap dish can be absent from a kitchen’s five highest-rated results. Each sort exposes its own leading candidates. | Three calls per comparison. Results describe eligible returned dishes. |
| Simulate time from stored timestamps and push changes with SSE | No separate scheduler. Progress continues when clients disconnect. | Each connected client reads the current order about every two seconds. This is a simulator with a fixed clock. |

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

The official catalogue supplies all 3,000 examples. The loader verifies both SHA-256 fingerprints, maps each restaurant ID to its cuisine and city, and passes only the dish name to the feature extractor. Cuisine is the training label. City is a split key. Neither the restaurant description nor any order, evaluation prompt, expected answer, price, location or identifier is a feature. The training command has no external service or model dependency.

### Validation and selection

A family is the lowercased, trimmed name without a final Regular, Special, Large or Combo suffix in parentheses. Other qualifiers remain part of the name. Splits are made before aggregating duplicates. Every family has one cuisine in v1. Each fold builds its own vocabulary, document frequencies, class statistics and weights from its training rows. Grouped comparison scores weight predictions by their original row count. The training command also scores all held-out raw names individually with the serving function. Abstentions count as misses.

The original model uses row frequencies, empirical priors and add-one smoothing. The alternate Bayes model uses one observation per family and uniform class priors. The other candidates use unit-length TF-IDF vectors and choose either the nearest individual family, the nearest class centroid, or the largest ridge-regression score. Ridge uses one-hot targets and a fixed penalty of one. The comparison uses the same word features in both views, with boundary-padded trigrams alone or character grams of lengths two through four.

For each outer fold, the selection procedure tries each candidate on inner leave-one-family-out folds of the outer training data. It takes the highest correct row count, breaks ties by the fixed candidate order, refits on the outer training set and scores the held-out rows. The outer fold can be a whole family or a whole city. The nested score measures this selection procedure. Choosing a single recipe on the complete development comparison and reporting its winning score introduces selection optimism, so the [report](eval/ranker.json) shows both. No independent catalogue of new families is available.

### Serving the fixed model

Each distinct training name contributes one vector. A token that occurs in a name gets binary term frequency and an inverse document frequency of `1 + log((1 + number of families) / (1 + families containing the token))`. The trainer normalizes each vector, sums by cuisine and normalizes each sum. Multiplying the resulting centroid weights by query IDF ahead of time lets the Worker add sparse weights for unique query tokens. Each term stores alternating class indices and weights. A query's length factor is shared across cuisines and drops out of the comparison.

The Worker loads the saved weights once. A per-model cache stores spelling fragments only for known training words. It never stores free-form prompts, inferred labels or unknown words. At least one known whole word or trigram is required. A prediction can reorder already eligible matches when the user has no explicit cuisine, cheapest or fastest preference. A spelling suggestion requires a question. Eligibility, cart changes and confirmations remain in the commerce handlers.

## Conversation and streaming

Genie builds a vocabulary of contiguous menu phrases and resolves longer matches before shorter ones. It distinguishes a food name from a restaurant name, extracts budgets and delivery durations separately, and applies diet and allergen restrictions before ranking. An unknown restaurant triggers one clarification. A general meal request searches eligible food across cuisines. A compatible order produces a preview. Only an affirmative reply referencing an active review can enter the checkout branch. Free-form catalogue descriptions cannot trigger a transition.

Genie calls the same in-process registry as the MCP endpoint. Zod validates both directions. Streamed tool events surround the real handler and record elapsed time. Text is composed locally and streamed in short chunks. Closing a tab stops its stream. Status derives from elapsed time, so a restart or disconnected tab cannot freeze an order.

### When Genie asks and when it acts

An unknown restriction, multiple competing dishes or an ambiguous cart edit produces one question. A request to compare runs the same eligible search sorted by price, ETA and dish rating. The planner groups repeated winners by dish ID, saves the exact offered IDs, quantities and limits, and waits for a selection. A choice such as “2” or “the fastest one” resolves against those saved IDs before any quantity edit. If a requested quantity is unaffordable, the planner can offer fewer portions of the same dish. An offer alone never adds an item.

When a user changes their diet, exclusions, ETA or spending limit after a preview, the old approval is invalidated. `reconcile` tests the entire cart. Compatible limits become active. Conflicting limits go into a hold. A held cart remains visible and can be repaired by removing items, making a compatible replacement or reducing an excessive quantity. Both preview and placement enforce the hold in the tool registry. An unverifiable restriction on an existing cart requires clearing it. The UI countdown is advisory. The server deadline is authoritative, including on the second confirmation.

The app streams the tool events as the handlers run. It then emits the prepared reply in chunks of up to four words, pausing 9 ms between chunks. Chat latency therefore includes deliberate pacing and differs from classifier inference latency.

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
