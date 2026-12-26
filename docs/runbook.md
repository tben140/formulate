# Runbook

What's watched, who hears about it, and what to do when something breaks.
It's written for one maintainer and a demo store, so "on call" means "the
maintainer, by email". [SHO-157](https://linear.app/shopify-project/issue/SHO-157)
records when paging tooling would earn its place.

## What's monitored

| Signal                   | Covers                                            | Where it lands                                                      |
| ------------------------ | ------------------------------------------------- | ------------------------------------------------------------------- |
| Sentry `web`             | Browser and server errors, error-boundary catches | Sentry, email alert on a new issue                                  |
| Sentry `app`             | JavaScript errors in the Expo app                 | Sentry, email alert on a new issue                                  |
| Sentry `worker`          | Uncaught Worker errors, Klaviyo rejections        | Sentry, email alert on a new issue                                  |
| Cloudflare observability | Every Worker request: status and log lines        | Cloudflare → Workers → `formulate-api` → Logs                       |
| Vercel Speed Insights    | Real visitors' LCP, CLS and INP                   | Vercel → `web` → Speed Insights                                     |
| Lighthouse CI (web)      | Lab performance and accessibility                 | GitHub Actions: each preview that builds, weekly on production      |
| Lighthouse CI (theme)    | Lab performance and accessibility                 | GitHub Actions: every PR (seconds unless the theme changed), weekly |
| Playwright e2e           | Browse, cart, search, accessibility scans         | GitHub Actions: each preview that builds                            |

None of them sees the theme's own JavaScript errors or Shopify checkout,
which Shopify runs. Previews only build for changes that can affect the web
app (`apps/web/vercel.json`, `ignoreCommand`), so an app-, theme- or
docs-only PR gets no web e2e or Lighthouse run. The theme's Lighthouse job
skips when its store secrets are missing.

**Not in place yet:**

- **Sentry DSNs:** the `web` DSN is pending in Vercel, and the `app` and
  `worker` projects don't exist yet. Until both are done, Sentry is off.
- **Uptime check:** one free Sentry uptime monitor on the production web
  URL is planned. Until then, an outage is noticed by people, not
  automatically.

## When an alert arrives

1. **Is it real and current?** Open the Sentry issue and check the event
   count, the first and last seen times, and the environment. One event from
   a preview deployment can wait; a climbing count in production can't.
2. **Is it us or a dependency?** Most failures here are upstream. Check the
   status pages under [Dependencies](#dependencies) before reading code.
3. **Did a deploy cause it?** Compare the issue's first-seen time with the
   latest production deployment in Vercel, the Worker's deploy history and
   the theme's last publish. If they line up, roll back first and debug
   afterwards.
4. **Write it down.** Record anything beyond a one-line fix in a Linear issue:
   what broke, how it was noticed, what fixed it, and what would have caught
   it sooner.

## Per surface

### Web (`apps/web`, Vercel)

- **Diagnose:**
  - Sentry `web` for the error and stack.
  - Vercel → Deployments → the deployment → Logs, for server output.
  - A Storefront failure (bad token, Shopify down) renders the readable
    error state in the page, not a crash. If the whole site shows it, the
    Storefront token or Shopify is the place to look.
- **Roll back:** Vercel → Deployments → the last good production
  deployment → **Instant Rollback**. It's immediate and needs no build.
  Then revert the bad commit on `main`, so the next deploy doesn't bring
  it back.
- **Secrets:** Vercel → Project → Settings → Environment Variables.
  Changing one only takes effect after a redeploy.

### Worker (`apps/api`, Cloudflare)

- **Diagnose:**
  - Sentry `worker`.
  - Cloudflare's request logs. They hold status codes and Klaviyo's message,
    never the email address.
  - A 429 is the rate limiter working.
  - A 502 with "rejected" means Klaviyo answered with an error, of any
    kind. The log line `klaviyo subscribe failed` has Klaviyo's status, and
    that decides the fix:
    - 401 or 403: the private key is revoked, rotated or lacks a scope.
      Rotate it (below).
    - 400 or 404: the request or the list id. Check `KLAVIYO_LIST_ID` still
      names a list.
    - 429: Klaviyo is rate limiting us. Wait; nothing to rotate.
    - 5xx: Klaviyo is down. Check its status page; nothing to rotate.
- **Roll back:**
  - **First, check the bad deploy didn't add a Durable Object.** Cloudflare
    refuses a rollback across a Durable Object migration, and a rollback never
    reverts Durable Object storage. If the bad deploy added a migration, go
    forward instead: fix the code but keep every class and migration tag
    production already has (v1 `RateLimiter`, v2 `CampaignLog`, v3
    `OrderBackup`), then deploy it yourself as below. A plain revert that drops
    a class can't be deployed.
  - Cloudflare → Workers → `formulate-api` → Deployments → the last
    version known to be good → **Rollback**. That may not be the previous one:
    every secret change makes a version too, so the one before can be the same
    bad code.
  - Or, from a checkout with Cloudflare credentials: `pnpm --filter
@formulate/api exec wrangler deployments list`, then `pnpm --filter
@formulate/api exec wrangler rollback <version-id>` with the last version
    known to be good. Always give the id: without one it goes back a single
    version.
  - **Then reapply any secret rotated since that version.** A rollback brings
    back the secret values it was deployed with. Run `pnpm --filter
@formulate/api exec wrangler secret put <NAME>` for each one, and check the service that uses it (a test sign-up for Klaviyo).
  - **Then check Shopify still sends orders.** Shopify deletes a subscription
    whose deliveries keep failing, and restoring the Worker doesn't bring it
    back. Once the order webhook is live, check `orders/create` is still
    subscribed and re-create it if not, as in the
    [Worker runbook](runbook-api-worker.md).
  - **Then check the campaign log for gaps.** If campaign deliveries may have
    been interrupted, compare `campaigns history` with the records' current
    fields in Shopify and note any edit it missed: restoring the Worker resumes
    later deliveries but doesn't recover lost ones.
  - Then revert on `main`. **That deploys nothing:** the Deploy API workflow
    only runs by hand (Actions → Deploy API → Run workflow), from a branch
    whose `wrangler.jsonc` has all three migrations. Check the bindings first
    and the live version afterwards, as in the
    [Worker runbook](runbook-api-worker.md).
- **Secrets:** `pnpm --filter @formulate/api exec wrangler secret put <NAME>` or the Cloudflare dashboard,
  always as type **Secret**. They live only in Cloudflare. A deploy leaves
  them unchanged; a rollback doesn't (above).

### Theme (`apps/theme`, Shopify)

- **Diagnose:**
  - Preview the theme in the editor.
  - Use the browser console on the storefront.
  - Run `pnpm --filter @formulate/theme lint`, which runs Theme Check.
  - Lighthouse CI flags performance and accessibility regressions on the PR.
- **Roll back:** Online Store → Themes → the previous theme in the theme
  library → **Publish**. Themes are pushed unpublished
  (`pnpm --filter @formulate/theme push`) and published by hand, so the last
  good version is always still in the library. Keep it there until the new
  one has been live for a day.

### App (`apps/mobile`, Expo)

- **Diagnose:**
  - Sentry `app` for JavaScript errors.
  - The Metro terminal when running in Expo Go.
  - Native crashes are only reported from a development or store build.
- **Roll back in development:** revert the commit and restart the dev server.
- **Roll back a TestFlight build:** a build on a phone can't be changed from
  here, and there's no EAS Update channel yet.
  1. In App Store Connect → TestFlight, **expire** the bad build, so nobody
     else installs it. Testers can go back to an earlier build that hasn't
     expired from the TestFlight app (**Previous Builds**).
  2. Revert the commit, then build and submit a corrected build, with a higher
     build number.
  3. Ask testers to update; the bad build stays on a phone until they do.

  With EAS Update in place, a JavaScript-only fault can be fixed by
  republishing the previous update instead.

## Before a release

Automated tests cover a lot; these are what they can't. Run through them
before merging a batch to `main`, and tick them in the release PR.

**Automated, and green:**

- [ ] CI on the release PR: lint, typecheck, unit tests on every package,
      the warehouse tests, the security audit.
- [ ] Playwright on web (Chromium and WebKit), the theme's accessibility
      scans, and the app's web build. **Open the theme and app
      runs and check the tests ran:** both jobs go green without testing
      anything when a store secret is missing.
- [ ] **The theme's journeys, started by hand:** Actions → Accessibility
      (theme) → Run workflow. A PR's run only scans pages and skips the
      journeys, so check they ran in this one.

**By hand, in test mode (checkout runs Shopify's test gateway on the demo
store, so nothing is charged or shipped):**

- [ ] **Order, end to end.** Add to cart on web, check out with a test card,
      then check each of these separately, as one can work without the others:
  - Klaviyo shows Placed Order on the profile.
  - **Accepting tracking:** PostHog shows one `order_completed`, sent by the
    checkout pixel, and Cloudflare's logs show its `POST /orders/counted`
    succeeding. Check again after the backup's delay (10 minutes): still one.
    That shows no duplicate yet, not that the backup was cancelled, because a
    failed send is retried for about two days. Look once more after that.
  - **Declining tracking, in a second order:** Cloudflare → `formulate-api` →
    Logs shows the webhook, and after the backup's delay PostHog shows one
    pseudonymous `order_completed` (its id names no one, and isn't the
    shopper's). A webhook that succeeded doesn't prove this,
    because the send comes later and can fail.
  - The second and third need the pixel installed, the `orders/create` webhook
    subscribed, and the Worker's `SHOPIFY_WEBHOOK_SECRET` and `POSTHOG_KEY` set
    ([Worker runbook](runbook-api-worker.md#going-live-with-the-rest)).
- [ ] **Subscription lifecycle.** Buy a subscription the same way, and check
      Recharge shows it. Once the subscription portal is deployed, also skip
      the next delivery, pause it and cancel it from the customer account:
      Recharge shows each change.
- [ ] **The app's release check** on the iOS simulator:
      `maestro test apps/mobile/.maestro/add-to-cart.yaml`. A TestFlight build
      can't run on the simulator, so make a simulator build from the same
      commit on the Mac: in `apps/mobile`,
      `pnpm exec expo run:ios --configuration Release`. Then open the TestFlight
      build itself on an iPhone and add something to the cart.

**Straight after the deploy:**

- [ ] **Smoke test production web:** the home page, a product page, add to
      cart, the cart drawer, Checkout opening Shopify's checkout.
- [ ] **Worker:** a request to the API returns normally, and Cloudflare logs
      show no new errors. Then check the rate limiter: six quick `POST /`
      calls with `content-type: application/json` and the body `{}`, from one
      address, should turn into `429`
      ([Worker runbook](runbook-api-worker.md)). A limiter can look healthy in
      the deploy output and enforce nothing.
- [ ] **Theme:** the published theme's home and product pages, and add to
      cart.
- [ ] **Watch for an hour:** Sentry, Cloudflare logs, Vercel Speed Insights.

**Once before the first release:**

- [ ] **Rehearse a rollback.** Vercel → `web` → Deployments → a previous
      production deployment → Instant Rollback, check the site, then roll
      forward again. Knowing the steps before they're needed is the point.

## Dependencies

| Service    | Status page                         | What breaks without it                                                                           |
| ---------- | ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| Shopify    | https://www.shopifystatus.com       | Everything: catalogue, cart, checkout, theme                                                     |
| Vercel     | https://www.vercel-status.com       | The web storefront                                                                               |
| Cloudflare | https://www.cloudflarestatus.com    | App sign-ups; restock alerts, deletion, reviews and the subscription portal once their PRs merge |
| Klaviyo    | https://status.klaviyo.com          | Email sign-up, flows, back-in-stock; the shop keeps selling                                      |
| Recharge   | https://status.rechargepayments.com | Subscription pages and new subscriptions at checkout                                             |
| Sentry     | https://status.sentry.io            | Visibility only; nothing customer-facing                                                         |

## Leaked or compromised credentials

Rotate first, investigate second. The repository is public, so assume
anything committed has been copied, even if it was removed straight away.

| Credential                       | Rotate at                                              | Then update                                                                                                                                                                    |
| -------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Storefront API token             | Shopify admin → Headless channel → the storefront      | Vercel and EAS environment variables and the GitHub Actions secret `SHOPIFY_STOREFRONT_TOKEN`, then rebuild the app (see below)                                                |
| Klaviyo private key(s)           | Klaviyo → Settings → API keys (create new, revoke old) | `wrangler secret put` on the Worker                                                                                                                                            |
| Shopify app client secret        | Dev Dashboard → the app → Settings → rotate secret     | `wrangler secret put` on the Worker straight away: `SHOPIFY_APP_CLIENT_SECRET` (the live campaigns webhook), and `SHOPIFY_WEBHOOK_SECRET` if the same app subscribes to orders |
| Recharge Admin token             | Recharge → Apps → API tokens                           | `wrangler secret put` on the Worker, once the portal (#90) is deployed                                                                                                         |
| Cloudflare API token (CI deploy) | Cloudflare → My Profile → API Tokens                   | GitHub repository secret                                                                                                                                                       |
| Sentry auth token                | Sentry → Settings → Auth Tokens                        | Vercel environment variable                                                                                                                                                    |

**The Klaviyo key: the order depends on why.** For a leak, revoke the old key at
once, then set the new one on the Worker and test it. Requests that use it fail
in between, which is the right trade. For a routine change, create the new key,
set it and test it, then revoke the old one.

Test the route whose key changed, because one working says nothing about the
other: a newsletter sign-up for `KLAVIYO_PRIVATE_KEY`, and a back-in-stock
request in the app on a sold-out product for `KLAVIYO_BACK_IN_STOCK_KEY`.

**The app keeps the old Storefront token until it's rebuilt.**
`EXPO_PUBLIC_*` values are compiled into each app build, so a new value in
EAS changes nothing on phones that already have the app. In order:

1. Create the new token alongside the old one.
2. Update EAS, Vercel and the GitHub Actions secret, redeploy web, and ship a new app build.
3. Revoke the old token once the new build is out. Phones that haven't
   updated then lose the catalogue until they do. That's the trade-off:
   revoke at once for a real leak, wait for the update otherwise.

Public by design, so they never need rotating for a leak:

- Sentry DSNs;
- the Klaviyo public site key;
- the PostHog project key.
