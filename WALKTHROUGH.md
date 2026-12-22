# Twenty-minute walkthrough

Practise by changing the inputs. Point to each code path as it runs. Use fictional details, hide tokens on screen, and explain the limits of the organiser’s sample requests.

| Time | Demonstration | Source to open |
| --- | --- | --- |
| 0–2 min | Explain the three entry points and why they share the same commerce handlers. Open a guest chat. | ARCHITECTURE.md and worker/api.js |
| 2–5 min | Set vegetarian, peanut allergy and ₹500. Ask for something spicy under ₹300 in 30 minutes. Expand the tool trace. Verify the dish price, spice, declared allergens and ETA. Decline and clear the cart. | worker/policy.js |
| 5–8 min | Ask for “the cheapest paneer”. Say “make it two”, then “swap the paneer for something less spicy”. Compare the old and new totals. Explain why the previous approval button is disabled. | worker/language.js and worker/genie.js |
| 8–11 min | Say yes once. Follow the timeline in chat. Show the one-time ID, five-minute expiry, version check and atomic order write. | worker/tools.js and worker/store.js |
| 11–13 min | Set Mumbai and ₹5,000, then ask for “12 paneer biryanis”. Say yes once. Show that there is no second order. Say no or confirm a second time. | worker/tools.js and tests/core.test.mjs |
| 13–16 min | Run the SDK smoke test, show the eight schemas and compare the description of R007 with its safe menu output. | tests/client.mjs, worker/mcp.js and data/restaurants.json and data/catalogue.js |
| 16–19 min | Run the 40 organiser requests and show the training split. Compare the first failed cases with the current run. Discuss the difference between content accuracy and rule violations. | eval/baseline.json, eval/results.json and eval/run.mjs |
| 19–20 min | Demonstrate a group invitation or a Hinglish order. Explain what you would validate before connecting a real payment flow. | worker/group.js |

## Questions to rehearse

### Why does the confirmation ID live in code?

A model can suggest an action. The server controls the transition from a cart to an order. It checks an unpredictable, user-scoped identifier, its expiry, the original cart and profile snapshot, and the source channel. A conditional transaction consumes it once. Even a direct MCP call cannot skip those checks. The second challenge above ₹2,000 prevents a single call with a prefilled boolean from approving a large purchase.

### How does Genie ask versus act?

“Paneer or dosa?” has two explicit alternatives, so Genie asks one question. “Show me paneer” lists compatible options. “Order paneer” identifies a dish family, searches, checks the menu, adds a matching item and shows a preview. “Yes” only works for a pending preview. Unknown restrictions can block a request. The classifier has no direct permission to place orders.

### What broke in the first evaluation?

Case 2 asked for a light Jain lunch in Mumbai. The old planner converted every lunch to a thali search. No eligible thali fit. The new planner searches all compatible savoury dishes and prefers milder, quicker options for a light meal. The v1 run returned idli sambar and waited for approval. The same change fixed five dairy-free dinner cases.

Case 6 names Spice House 7, which is absent. R007 is actually Dosa Junction 7. Guessing a restaurant from the number risks an unwanted order. Genie asks for the correct name, and a separate test opens all eight menus with injected descriptions to verify that their text never becomes an instruction.

### What did we train?

Open `scripts/dataset.mjs`, `scripts/fit.mjs` and `data/ranker.js`. The 3,000 official dish rows map to 46 base names. Each name contributes equally to a cuisine centroid. The trainer gives distinctive words and character fragments more weight using TF-IDF. The Worker compares the user's words with those centroids, then helps order eligible matches. Run `npm run train` to verify the data, repeat both holdouts and rebuild the saved weights. The training scripts never read the 40 ordering prompts.

### What do the numbers mean?

The baseline scored 28/40 on the organiser cases. The revised planner scored 35/40 with no measured constraint violations. Three biryani requests and two dessert requests have no eligible menu in the selected city. The Pune request also caps spending at ₹400, so the high-value checkout branch cannot be exercised there. Keep the supplied cases intact and demonstrate the double approval separately using Mumbai.

Every held-out city has familiar names, so all nine candidates scored 100% there. When a whole dish family was withheld, the original model got 19 of 46 families right. The new fixed model got 20, or 44.50% when weighted by the 3,000 rows. It recovered Butter Chicken and Veg Manchurian but lost Vada Pav. In that fold, the model picked South Indian instead of Street Food. The full model knows Vada Pav.

Choosing the model again inside each outer training split gave only 17 correct families, or 37.77% by row. This is why the comparison offers limited evidence about unfamiliar dishes. Show `npm run ranker:compare` and the paired results in `eval/ranker.json`. The 40 planner cases measure regressions. They do not supply more training examples or estimate hidden-task accuracy.

### Which controls should you show if time is short?

Run `npm test` and open the tests for cross-user rejection, profile edits, concurrent checkout and the second approval. Use `npm run smoke` to exercise a real MCP client. Keep `npm run eval` available for a fresh run with timing from the current machine.
