# Double Helix — project docs

Architecture, domain notes and decision records for a Shopify storefront built
three ways over one data and design layer.

This folder is also an [Obsidian](https://obsidian.md) vault. Open `docs/` as a
vault to browse it as a graph; it is plain markdown either way.

> **Links must be standard markdown, not `[[wikilinks]]`.**
> GitHub renders `[[Domain model]]` as literal text. In Obsidian, turn wikilinks
> off under **Settings → Files & Links → Use [[Wikilinks]]**.

## Start here

| Note                                    | What it covers                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| [Architecture](architecture.md)         | The three surfaces, what they share, and where they deliberately diverge                         |
| [Domain model](domain-model.md)         | Customer, product, cart, order, subscription — and where Shopify's shape and ours disagree       |
| [Decision records](adr/README.md)       | Why things are the way they are, with alternatives                                               |
| [The demo store](demo-store.md)         | What visitors are told, how the store is configured to behave like a real one, resetting stock   |
| [Case study](case-study.md)             | The decisions, what each cost, and what went wrong (draft)                                       |
| [Runbook](runbook.md)                   | What's monitored, what to do when it breaks, rolling back each surface, rotating credentials     |
| [Evidence](evidence.md)                 | The numbers behind the claims, with the run or commit each came from                             |
| [Try the demo](try-the-demo.md)         | Draft: where a reviewer finds each storefront, a ten-minute tour, and the owner's open decisions |
| [Security](security.md)                 | Supply-chain and CI defences, and the record of each dependency audit                            |
| [AI agents](agents.md)                  | UCP, WebMCP tools, llms.txt and Markdown pages: how agents read and buy                          |
| [Compliance](compliance.md)             | Subscription rules (UK and California): cancelling, reminders, notices, and what is still open   |
| [Domains](domains.md)                   | Which address serves what, the DNS behind it, and why checkout has its own subdomain             |
| [Portfolio drafts](portfolio/README.md) | One-thing pages for clients, and blog outlines (drafts for Ben to rewrite)                       |

## Surfaces

| Note                             | Surface                                                            |
| -------------------------------- | ------------------------------------------------------------------ |
| [Web storefront](surface-web.md) | `apps/web` — Next.js 16, React Server Components, Vercel           |
| [Mobile app](surface-mobile.md)  | `apps/mobile` — Expo SDK 58, TanStack Query, Checkout Sheet Kit    |
| [Liquid theme](surface-theme.md) | `apps/theme` — Shopify Online Store, web components, no build step |

## Integrations

| Note                                                  | Status                                                                                    |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [Recharge](integration-recharge.md)                   | Installed; subscription flows live in Klaviyo. Read-only portal in review (#80)           |
| [Klaviyo](integration-klaviyo.md)                     | Live on web and the theme: email capture, events, flows. App events in review (#107)      |
| [Customer accounts](integration-customer-accounts.md) | Sign-in with order history on web (SHO-70); the app follows in its own change             |
| [PostHog](integration-posthog.md)                     | Web, app and theme, with orders from a Shopify custom pixel                               |
| [Pay later](integration-pay-later.md)                 | Klarna and Clearpay: storefront side ready; providers not set up yet                      |
| [GrowthBook](integration-growthbook.md)               | A/B tests, analysed in Databricks. Web code in review (#265)                              |
| [Experiments](experiments.md)                         | What a test can show at this size, the A/A test, the statistics checked on synthetic data |

## Operations

| Note                                        | What it covers                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [API Worker runbook](runbook-api-worker.md) | What the Worker serves, which secrets and Durable Objects each route needs, deploying, checking and rolling back |
| [Fallow](fallow.md)                         | Dead code, duplication and complexity: what CI checks, the baselines, and updating them                          |

## Out of scope, kept for reference

These describe work that is explicitly **not** being built in the current push.
They exist because the reasoning is worth keeping, not because they are queued.

- [B2B vs blended](future-b2b.md)
- [POS extension](future-pos.md)

## What lives where

Three homes, and a fact never lives in two of them.

|                           | Holds                                                            | Public                        |
| ------------------------- | ---------------------------------------------------------------- | ----------------------------- |
| **`docs/` (this folder)** | Architecture, domain model, decision records, integration design | Yes — part of the deliverable |
| **Linear**                | Execution: what is being built, by when, in what order           | No                            |
| **Personal vault**        | Career notes, target employers, applications                     | No — outside this repository  |

The practical rule: **`docs/` answers "why is it like this?", Linear answers
"what is happening now?"** Sprint state and ticket status are deliberately
absent here, because a markdown file cannot stay honest about them.

Instructions aimed at coding agents live in [`AGENTS.md`](../AGENTS.md) at the
repository root, and in a per-app `AGENTS.md` beside each surface.
