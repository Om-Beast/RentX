# Booking assistant

Open `/assistant` as a customer. Enter a pickup city and dates, add optional vehicle preferences, select a result and review its price. Approval creates a real hold through the same transaction as ordinary checkout. The assistant can show live inventory and send the customer to sandbox payment.

```mermaid
flowchart TD
    Input[Trip text and fields] --> Decide{Text provided}
    Decide -->|Yes| Model[Gemini search tool]
    Decide -->|No| Form[Structured fields]
    Model --> Validate{Valid tool arguments}
    Validate -->|Valid| Search[Inventory and availability]
    Validate -->|Unavailable| Form
    Form --> Search
    Search --> Quote[Stored expiring quote]
    Quote --> Consent{Customer approval}
    Consent -->|Approved| Hold[Reservation transaction]
```

- The Gemini adapter asks for one `searchVehicles` function call. It parses the shape and arguments with Zod. Request-provided structured filters take precedence. Insufficient details return a clarification response. Dates, compatibility, inventory and the total price come from deterministic checks.
- A model call has a 2.5-second deadline, a cap of four concurrent calls per process and a breaker after three failures. The open interval is 30 seconds. The same search works from the structured form when the provider is unavailable.
- Proposal creation stores the actor, vehicle, timestamps, locked price, five-minute deadline and fingerprint. Approval verifies ownership, checks the fingerprint and calls the reservation service in one transaction. It rejects a changed quote. Two concurrent matching approvals return the same booking.
- The model receives only the user-supplied text. The app passes no token, customer record, payment credentials or unrestricted tools. Avoid submitting personal information in trip preferences.
- The search queries up to 40 sorted database candidates and returns up to five verified results. It can miss a suitable vehicle deeper in a large list. That bound keeps provider-driven database work predictable. [Gemini function-calling documentation](https://ai.google.dev/gemini-api/docs/function-calling)

## Evaluation

[Executable cases](../backend/experiments/checks.mjs) cover a valid allowed tool, invalid tool output, provider unavailability with and without required fields, approval authorization, stale and expired quotes and concurrent approval. The [browser case](../backend/experiments/browser.mjs) checks the visible approval flow and persisted booking. The [published run](BENCHMARKS.md) records measured outcomes using deterministic provider fixtures. A live provider evaluation would assess extraction accuracy, latency, token usage and cost using configured Gemini credentials. Those figures are pending.
