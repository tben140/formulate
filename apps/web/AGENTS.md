# AGENTS.md — apps/web

Rules specific to the Next.js storefront. The root [`AGENTS.md`](../../AGENTS.md)
applies as well; this file only records what is different here.

Background: [`docs/surface-web.md`](../../docs/surface-web.md).

## Server-first, by default

Every Storefront query runs in a **React Server Component**. That is not
incidental — it is why the Storefront token never reaches the browser.

- Do not add `"use client"` to reach for a hook when a Server Component can do
  the work. Push client boundaries as far down the tree as they will go.
- Do not introduce TanStack Query or any client-side fetching cache. RSC already
  fetches per request on the server; a second cache layer solves a problem the
  framework has solved. TanStack lives in `apps/mobile` and belongs there.

## Environment variables

```
SHOPIFY_STORE_DOMAIN
SHOPIFY_STOREFRONT_TOKEN
SHOPIFY_API_VERSION
SHOPIFY_SHOP_ID
SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID
```

The last two are for customer sign-in (SHO-70) and aren't secret, but they stay
server-side like the rest: every Customer Account API call happens on the
server, and the buyer's tokens live in an httpOnly cookie. See
[`docs/integration-customer-accounts.md`](../../docs/integration-customer-accounts.md).

⚠️ **Never add a `NEXT_PUBLIC_` prefix to any of these.** The prefix inlines the
value into the client bundle. Nothing in this app needs the token client-side,
and adding the prefix would ship a credential for no reason.

If a future feature genuinely needs Shopify data in the browser, route it through
a Server Action or a route handler rather than exposing the token.

The Admin API token must never appear in this app at all — see the root
`AGENTS.md`.

Local values go in `apps/web/.env.local` (gitignored). `packages/shopify`'s smoke
test reads the same file:

```bash
pnpm --filter @formulate/shopify smoke
```

## Errors

`request()` returns `StorefrontResult<T>`, a discriminated union — it does not
throw for expected failures. Narrow it and render
`components/storefront-error.tsx`. Do not wrap calls in `try`/`catch` and do not
throw the error onward to an error boundary; the point of the Result type is that
a bad token produces a readable page.

## Styling

Tailwind v4, consuming `@formulate/tokens/theme.css`.

Use token-backed utilities (`text-foreground-muted`, `border-border`,
`max-w-5xl`) rather than raw values. A hex code or arbitrary value in a class name
is a token that should exist — add it to `packages/tokens/src/tokens.ts` instead,
which also moves the other two surfaces.

Layout values are matched against the Liquid theme deliberately: `max-w-5xl`,
`px-4`, `py-8`, nav `py-4`. Changing one without the other breaks parity.

## Routing

`app/page.tsx` redirects `/` to the default collection. This is the one
deliberate structural divergence from the theme, which renders a real homepage
section instead — see
[ADR 0005](../../docs/adr/0005-parity-means-design-not-data.md). Do not
"fix" either side to match the other.

Route files export via `export { X as default }`, matching the workspace's
named-export convention.

## Build

`next.config.ts` lists `transpilePackages` for the workspace packages, because
they ship raw TypeScript rather than a build output. Adding a new workspace
dependency means adding it there too.

`cdn.shopify.com` is the only allowed remote image host.

## Tests

- `pnpm --filter @formulate/web test`: Vitest and Testing Library, in jsdom,
  for `lib/`, the client components, Route Handlers and Server Actions. Tests
  sit beside the file they cover (`cart.ts`, `cart.test.ts`). Server code runs
  against the real cookie helpers on `test/cookie-jar.ts`; mock only Shopify
  and Next (`redirect`, `revalidatePath`).
- `pnpm --filter @formulate/web test:e2e`: Playwright, for pages. Server
  Components are tested here, because Testing Library can't render them.
- Query by role and accessible name, as a shopper or a screen reader would,
  not by class or test id. Each component test file ends with an axe check.
- Shared data lives in `test/fixtures/`, as plain objects, so it can become
  Storybook stories later (SHO-227).
- ⚠️ Consent and the cart's owner checks are legal and privacy rules, not
  just behaviour. Their tests (`lib/klaviyo.test.ts`,
  `lib/product-analytics.test.ts`, `components/tracking-consent.test.tsx`,
  `lib/cart.test.ts`) change only with the rule.

## Klaviyo

Events go to `window._learnq`, **never** to `window.klaviyo`. The latter is
owned by `klaviyo.js`; assigning an array to it shadows the object the script
installs, and every event lands somewhere nothing drains — silently.

⚠️ **`klaviyo.js` loads only after tracking consent.** It is rendered by
`components/tracking-consent.tsx`, never directly in a layout or page. Before
consent `_learnq` is a plain array that nothing transmits. Loading the script
anywhere else would set `__kla_id` for shoppers who declined. Signing up for
emails does not grant tracking consent. See
[ADR 0008](../../docs/adr/0008-headless-tracking-consent-is-our-own.md).

Two things make this integration hard to verify, and both look like broken code:

- **Klaviyo does not transmit events for anonymous visitors.** They are cached
  in the browser until a profile is identified. So email capture is a
  dependency of demonstrating anything, not a follow-on.
- ⚠️ **It cannot be verified over plain HTTP.** Klaviyo derives its API URLs
  from the page protocol, so on `next dev` the profile call goes to
  `http://a.klaviyo.com` and fails while events still return 202. Test on a
  deployed HTTPS origin.

- ⚠️ **Never test with an `@example.com` address.** Klaviyo silently discards
  addresses it judges fake — `@example.com`, `@test.com`, anything containing
  `test`, `invalid` or `fake` — and still returns `202`. There is no public
  list of the patterns. Notably the **server-side** Shopify sync does not apply
  this filter, so the account can be full of `@example.com` profiles from
  seeded orders while every client-side attempt at the same domain vanishes.

`202` means _validated and queued_, never _recorded_. Nothing in the response
ever tells you an event was dropped.

Email capture (`components/email-capture.tsx`) does two things and both are
required: `POST /client/subscriptions/` creates the profile and records
consent, then `identify` tells the script in _this tab_ who the visitor is,
which is what flushes the cached events. The first alone leaves them cached.

There is no already-subscribed state to render. Klaviyo returns `202` for a new
profile and an existing one alike, so the success copy is worded to be true
under both — do not change it to "Thanks for subscribing".

`NEXT_PUBLIC_KLAVIYO_LIST_ID` is required alongside the public key. Both are
public by design; a list id names a destination, not a permission.

See [`docs/integration-klaviyo.md`](../../docs/integration-klaviyo.md).

## Vercel

- Links use `Link` from `@/components/link`, never `next/link` directly (lint
  enforces it). It prefetches on mouse hover or keyboard focus (never on touch) instead of whenever a
  link scrolls into view: viewport prefetching was about half of every page
  view's CDN requests, measured locally on 27 October 2026 (36–43 requests per
  page down to 17–19).

- The Vercel project's root directory is `apps/web`.
- Security headers, including the Content Security Policy, are in
  `lib/security-headers.ts`, sent by `next.config.ts` (so `next start` and the
  e2e tests get them too). A new third-party script or endpoint adds its host
  there, or `e2e/security-headers.spec.ts` fails.
- `vercel.json`'s `ignoreCommand` skips a preview build unless something in
  `apps/web`, `packages`, the root package or pnpm files, `turbo.json`,
  `.npmrc`, `.nvmrc` or `.vercelignore` changed
  since the branch's last successful deployment (`VERCEL_GIT_PREVIOUS_SHA`),
  so a push of several commits is judged on all of them. Production, a
  branch's first deployment, and a previous commit the shallow clone lacks
  (`git diff` errors) all build. It exists because the free plan allows 1,000,000
  CDN requests a month and pauses the projects past that. By 26 October 2026,
  e2e and Lighthouse runs against every preview of every PR had used three
  quarters of it.
  - **Vercel's side:** when the command exits 0, Vercel cancels the
    deployment ("Canceled by Ignored Build Step").
  - **GitHub's side:** the check Vercel reports is a success, so a skipped
    preview never blocks a PR.
  - **Tests:** with no deployment there's no `deployment_status` event, so
    that preview gets no e2e or Lighthouse run. Manual runs and Lighthouse's
    weekly check are unaffected.
  - **The dashboard:** the same command is set in Vercel (Settings → Build
    and Deployment), which covers branches without this file; this file wins
    where both exist.
  - **A new top-level directory** the web app reads from needs adding to the
    command.
- `<Analytics />` and `<SpeedInsights />` are mounted last in `app/layout.tsx`,
  after the footer, so they never sit between semantic landmarks. Both render
  `null` outside Vercel.
- `.vercelignore` at the repository root exists because the Vercel CLI does not
  fully respect `.gitignore` when uploading. Do not delete it.
