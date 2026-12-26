# ADR 0014 — Commercial outcomes and platform-specific experiences

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

[ADR 0005](0005-parity-means-design-not-data.md) establishes shared design
tokens and independent rendering. A subscription offered through three
channels also needs consistent terms, even when the checkout hand-off differs.

## Decision

1. **Commercial parity.** Compare the same market, currency, buyer eligibility,
   products, plans, quantities, address and offer window. Each surface must
   agree with checkout on what the shopper buys, pays and renews. Record any
   intentional channel restrictions before comparing outcomes.
2. **Experience parity.** Shoppers should be able to complete the same core
   tasks, understand errors and recover accessibly. Verify the result on each
   surface. Retain the common design tokens.
3. **Platform strengths.** A native checkout sheet, a link on the web and
   Shopify's hosted checkout from Liquid can fulfil the same task. Prefer each
   platform's established controls and navigation. A platform-only capability
   needs a reason and an entry in the root parity overrides. Record the
   fallback for other surfaces or explain why the capability has no equivalent.

This extends ADR 0005. Publication and market differences remain valid.
[ADR 0006](0006-checkout-handoff-differs-per-surface.md) remains in force.

## Alternatives considered

Identical controls compromise native navigation and merchant editing. A visual
comparison alone misses changes to quantities, discounts and repeat charges.

## Consequences

Compare [commerce scenarios](../commerce-verification.md) alongside visual and
accessibility checks. Each implementation needs evidence. Shared helpers reduce
duplication but cannot verify Shopify configuration or checkout behaviour.

## Revisit when

A new channel, market or pricing model introduces intentional differences in
what an otherwise equivalent shopper can buy.
