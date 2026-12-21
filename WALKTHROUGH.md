# Twenty-minute walkthrough

Practise by changing the inputs. Point to each code path as it runs. Use fictional details, hide tokens on screen, and explain the limits of the synthetic tests.

| Time | Demonstration | Source to open |
| --- | --- | --- |
| 0–2 min | Explain the three entry points and why they share the same commerce handlers. Open a guest chat. | ARCHITECTURE.md and worker/api.js |
| 2–5 min | Set vegetarian, peanut allergy and ₹500. Ask for something spicy under ₹300 in 30 minutes. Expand the tool trace. Verify the dish price, spice, declared allergens and ETA. Decline and clear the cart. | worker/policy.js |
| 5–8 min | Order paneer tikka. Say “make it two”, then “swap the paneer for something less spicy”. Compare the old and new totals. Explain why the previous approval button is disabled. | worker/language.js and worker/genie.js |
| 8–11 min | Say yes once. Follow the timeline in chat. Show the one-time ID, five-minute expiry, version check and atomic order write. | worker/tools.js and worker/store.js |
| 11–13 min | Change budget to ₹3,500 and request ten paneer tikkas. Say yes once. Show that there is no second order. Say no or confirm a second time. | worker/tools.js and tests/core.test.mjs |
| 13–16 min | Run the SDK smoke test, show the eight schemas and demonstrate the injected restaurant description that never appears in tool output. | tests/client.mjs, worker/mcp.js and data/catalogue.js |
| 16–19 min | Run the synthetic evaluation. Compare the first failed cases with the current run. Discuss the difference between content accuracy and rule violations. | eval/baseline.json, eval/results.json and eval/run.mjs |
| 19–20 min | Demonstrate a group invitation or a Hinglish order. Explain what you would validate before connecting a real payment flow. | worker/group.js |

## Questions to rehearse

### Why does the confirmation ID live in code?

A model can suggest an action. The server controls the transition from a cart to an order. It checks an unpredictable, user-scoped identifier, its expiry, the original cart and profile snapshot, and the source channel. A conditional transaction consumes it once. Even a direct MCP call cannot skip those checks. The second challenge above ₹2,000 prevents a single call with a prefilled boolean from approving a large purchase.

### How does Genie ask versus act?

“Pizza or dosa?” has two explicit alternatives, so Genie asks one question. “Show me pizza” lists compatible options. “Order pizza” identifies a dish family, searches, checks the menu, adds a matching item and shows a preview. “Yes” only works for a pending preview. Unknown restrictions can block a request. The classifier has no direct permission to place orders.

### What broke in the first evaluation?

Case 16 asked for biryani under ₹80. Matching a kitchen's cuisine admitted a cheap side dish from that kitchen. The price constraint passed and the task still failed. Search now distinguishes cuisine filters from a named dish and the planner checks the selected name. The regression test requires an empty cart and a clarifying question when that price cannot buy biryani.

Case 21 asked for two chicken biryanis. The earlier parser matched a generic chicken keyword and missed the “get me two” phrasing. Compound food names now precede generic keywords and quantity extraction handles that construction. The regression test verifies both the name and the count.

### What do the numbers mean?

Forty scenarios are synthetic and available in the repository. The fixes were informed by two failures on those same scenarios. The latest run is a regression result. Hidden evaluation and independently authored held-out samples are still necessary to estimate performance on unfamiliar users.

### Which controls should you show if time is short?

Run `npm test` and open the tests for cross-user rejection, profile edits, concurrent checkout and the second approval. Use `npm run smoke` to exercise a real MCP client. Keep `npm run eval` available for a fresh run with timing from the current machine.
