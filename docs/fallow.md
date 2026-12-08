# Fallow

[Fallow](https://github.com/fallow-rs/fallow) checks the whole monorepo for
unused files, exports and dependencies, for copy-pasted code, and for functions
that are too complex. CI runs it on every pull request (`pnpm fallow:check`, in
the "Lint, typecheck, build" job). A full run takes about two seconds and
about 120 MB of memory.

It's a root dev dependency pinned to an exact version, like everything else
under the 7-day release-age rule. The editor extension
(`fallow-rs.fallow-vscode`, recommended in `.vscode/extensions.json`) uses the
same pinned version, so Cursor and VS Code show what CI will report.

## Only new findings fail

The first run found findings that were already there. They're recorded in
`fallow-baselines/`, and CI fails only on findings that aren't in those
files:

| File             | What it holds                                                                   |
| ---------------- | ------------------------------------------------------------------------------- |
| `dead-code.json` | Unused files and exports kept on purpose, and two unlisted dependencies (below) |
| `health.json`    | Functions above the complexity limits (cyclomatic 20, cognitive 15, 60 lines)   |
| `dupes.json`     | Clone groups of 50 tokens or more                                               |

CRAP (complexity weighted by test coverage) is reported but doesn't fail the
run: CI gives fallow no coverage, so the score is a guess at which functions
the tests reach.

Fixing a baselined finding needs no other change. To take it out of the
baseline as well, run `pnpm fallow:baseline` and commit the smaller files.
Don't re-save a baseline to make a new finding pass: fix it, or, if it's
genuinely intended, suppress it with a `fallow-ignore-next-line` comment
that says why.

### What the dead-code baseline holds, and why

- `apps/web/components/product-description.tsx` and its `apps/mobile` twin:
  unused on the batch, because the product pages render `StoreHtml` instead.
  #289 (buy box first) brings them back as `ProductDetails` and
  `ProductSummary`.
- `isExpoGo` (#86, the account preview in Expo Go), `useCart` (several campaign
  and test PRs) and `KLAVIYO_PUBLIC_KEY` from `apps/mobile/lib/klaviyo.ts`:
  open pull requests import them.
- `expo-system-ui`: `app.config.ts` sets `userInterfaceStyle`, which Expo
  applies on Android only with `expo-system-ui` installed. iOS isn't affected.
  Adding a native dependency is a decision of its own, so it's left here.
- `postcss-load-config`: only a JSDoc type import in
  `apps/web/postcss.config.mjs`.
- `apps/web/components/link.tsx` exports `Link` both by name and as the
  default.

## What fallow is told that it can't see

`.fallowrc.jsonc` adds only what the built-in plugins (Next.js, Expo Router,
Vitest, Playwright, wrangler, GraphQL codegen) can't find:

- **Theme JavaScript.** Liquid loads it through the import map in
  `apps/theme/snippets/scripts.liquid`, so the components that module imports
  are listed as entry points. Keep the list in step with that file. A new
  component that isn't listed shows up as an unused file, which is the
  reminder.
- **Shopify Functions and UI extensions**, which the Shopify CLI builds.
- **Node scripts** in `apps/*/scripts/`, run by hand, by CI or by another
  tool's config.
- **Generated GraphQL types.** Their own findings are hidden, but they stay in
  the module graph, so the packages they import count as used.

`apps/warehouse` is Python, so fallow skips it.
