# Integration ownership and recovery

The repository maintainer owns triage until a named delegate accepts it.
The areas below identify the code or configuration owner for each change.
They describe expected behaviour when enabled. Verify the deployed revision,
provider settings and consent controls before relying on them. A source file,
environment variable or installed app alone does not establish availability.

## When something fails

1. Record UTC time, release, affected channel, route and error class. Use a
   synthetic shopper. Keep customer data, cookies, tokens, request bodies and
   checkout links out of public reports.
2. Separate catalogue reads, cart writes, checkout and optional integrations.
   If a price, renewal or identity is wrong, stop the affected offer or path.
   Keep unrelated purchases available. Reconcile an uncertain write with
   the service that received it before retrying: Shopify for carts and orders,
   Klaviyo for sign-ups, Recharge for subscriptions, Judge.me for reviews.
3. Check the signals below against the previous working release. Restore the
   last compatible configuration or code. Check persisted data, webhook routes
   and migrations first. A code rollback does not undo a subscription or charge.
4. Repeat the affected [commerce checks](commerce-verification.md). Verify
   refusal and withdrawal of consent, retries and duplicate events where
   relevant. Record the result privately and assign follow-up in Linear.

## Commerce and identity

| Owner and service                                                 | Data and permission boundary                                                                                               | Signal and recovery                                                                                                                                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storefront maintainers · Shopify Storefront, Liquid and Ajax Cart | Published products, selection, buyer context and cart contents. Keep private identifiers out of diagnostics.               | Compare availability and confirmed quantities with Shopify. Preserve an existing cart on transient failures. Refresh before repeating a write.                                                    |
| Store owner · Shopify checkout, Functions, delivery and payments  | Prices, plans, address and eligibility. Payment details stay in checkout. Advertise Klarna or Clearpay only where enabled. | Compare actual rates, discounts and payment methods with the offer. Withdraw incorrect messaging or the affected offer, restore compatible rules and test again.                                  |
| Account maintainers · Shopify Customer Accounts                   | Session credentials and buyer-specific orders. Require authenticated ownership for private reads and changes.              | Check sign-in, refresh and sign-out separately. Clear stale private state, retry authentication and verify a second account sees only its own data.                                               |
| Subscription maintainers · [Recharge](integration-recharge.md)    | Selling plans, customer contracts and renewal instructions. Require customer authorisation for contract changes.           | Compare plan, frequency and renewal delivery promised at checkout with the contract and its next charge. Pause unavailable controls and confirm the last operation with Recharge before retrying. |
| Reviews maintainers · Judge.me                                    | Published reviews for reads. For submissions, verify purchase and send only required reviewer and review fields.           | Monitor read failures separately from rejected writes. Hide unavailable ratings, preserve the draft and retry only after checking for an accepted submission.                                     |

## Delivery and measurement

| Owner and service                                              | Data and permission boundary                                                                                                                                                     | Signal and recovery                                                                                                                                                                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API maintainers · Cloudflare Worker and Durable Objects        | Sign-up, webhook and rate-limit state. Keep private keys in Worker secrets. Verify the caller for each protected route.                                                          | Inspect status counts, throttling and webhook delivery. Before deployment or rollback, compare every active binding, route and migration with the candidate. Retain compatible storage and check a synthetic request per route. |
| Marketing maintainers · [Klaviyo](integration-klaviyo.md)      | Newsletter address and preferences. Sign-up and behavioural tracking are separate choices. On a fresh visit, verify the script is absent until tracking is accepted, then loads. | Check the accepted sign-up and delivery to a controlled profile separately. Disable failing tracking independently. Keep checkout available and report sign-up failures honestly.                                               |
| Analytics maintainers · PostHog and Shopify pixel              | Consented activity and identity. Respect checkout's own consent choice. Keep fallback order counts anonymous.                                                                    | Check for duplicate orders, missing events and identity surviving sign-out. Stop affected capture, reset identity and retest decline, accept and withdrawal.                                                                    |
| Experiment maintainers · GrowthBook and Databricks             | Consented assignment, exposure and restricted order analysis. Keep raw customer data out of experiment configuration.                                                            | Compare exposures with assignments and export freshness. Serve control on failure or absent consent. Pause analysis if exports are incomplete.                                                                                  |
| Web maintainers · Vercel hosting, Analytics and Speed Insights | Build configuration, page paths and performance measurements. Exclude sensitive routes and identifiers from telemetry.                                                           | Check preview freshness, build logs, response errors and timings. Restore a known compatible deployment or disable affected telemetry independently.                                                                            |
| App maintainers · Expo and EAS                                 | Build configuration, public app values and signing credentials. Keep signing material outside the bundle.                                                                        | Check the release build on device. Halt a broken rollout and use a compatible previous build where supported. Verify checkout hand-off and return.                                                                              |
| Observability maintainers · Sentry                             | Redacted errors and traces. Exclude session data, customer details, health answers and checkout URLs.                                                                            | Check release tagging and a synthetic exception. Disable unsafe capture, restrict affected records and verify redaction before resuming.                                                                                        |

## Review and delivery tooling

The repository maintainer owns GitHub Actions, CodeRabbit and dependency
automation. Review inputs are repository changes and sanitised logs. If a
required check or review is missing, verify its trigger, base and commit.
Re-run only after checking the cause. Keep Ben's manual review pending until
CodeRabbit has covered the current changes. Never infer approval from silence.
