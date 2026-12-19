## Summary

<!-- 1–3 plain-English sentences: what changes, why, and any Linear issue IDs (e.g. SHO-123). -->

## Surfaces & scope

| Area                             | Included | Notes |
| -------------------------------- | -------- | ----- |
| Web (`apps/web`)                 | No       |       |
| Mobile (`apps/mobile`)           | No       |       |
| Theme (`apps/theme`)             | No       |       |
| API Worker (`apps/api`)          | No       |       |
| Shopify App (`apps/shopify-app`) | No       |       |
| Shared packages (`packages/*`)   | No       |       |
| Docs / CI / Tooling              | No       |       |

<!-- If a storefront surface is deliberately skipped, note why (or link the override in `AGENTS.md`). -->

## What changed

<!-- Group by feature or area in plain English; keep it scannable. -->

-

## How to review

<!-- Rough reading time and the best order to read the diff (especially for PRs over ~10 files). Add screenshots or preview notes for UI changes. -->

## Merge order & dependencies

<!-- Write `Standalone`, or list the exact base branch, prerequisite PRs, and any follow-ups. -->

## Verified

- [ ] `pnpm turbo lint typecheck build`
- [ ] `pnpm fallow:check`
- [ ] Automated tests / E2E / visual check (details below)

<!-- Note what was verified and anything explicitly NOT verified yet (e.g. needs a native build or live store data). -->

## Decisions & manual setup

<!-- Open decisions, environment variables, or Shopify / Vercel / Cloudflare / Klaviyo steps needed before or after merge. Write `None.` if not applicable. -->
