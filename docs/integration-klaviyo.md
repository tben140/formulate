# Integration: Klaviyo

**Status as of 2026-10-01:** onsite tracking, Viewed Product and Added to Cart
are live on web and theme and verified in Klaviyo's own feed. Started Checkout
is sent by web only; the theme leaves checkout to Shopify's own Checkout Started
(see [Which checkout metric](#which-checkout-metric)). Email
capture ships on web, theme and mobile. Nine lifecycle flows are live (see
[Flows](#flows)). The app sends the same three events as web, behind its own
consent choice ([The app's events](#the-apps-events-sho-109)). The Recharge flows have been
live since 6 October 2026 ([Recharge](integration-recharge.md#recharge--klaviyo-live)).

## Why Klaviyo

Klaviyo is where Shopify merchants' lifecycle marketing actually lives. Its
value in this project is not the emails — it is that it forces the storefronts to
emit a **coherent event stream from three different runtimes**, and then makes
any inconsistency visible in a third-party UI that we do not control.

That last part is the point. An event stream that only ever gets read by its own
author can be quietly wrong for months.

Alternatives considered: Shopify's own marketing automation (too coupled to the
Online Store to say anything about the headless surfaces), and Customer.io
(capable, but not what Shopify merchants ask for).

## Scope

| In scope                                        | Out of scope                     |
| ----------------------------------------------- | -------------------------------- |
| Onsite tracking on web and theme                | Klaviyo's mobile SDK             |
| Viewed product, added to cart, started checkout | Push notifications               |
| Email capture form                              | SMS                              |
| One or two lifecycle flows                      | Full segmentation strategy       |
| Recharge subscription events → Klaviyo flows    | B2B / company-level segmentation |

Klaviyo's **SDK** was excluded on mobile: it needs another native module and
another development build to demonstrate roughly what the web integration
already does.

⚠️ **That reasoning assumed the `/client/` endpoints were reachable from a
native app. They are not** — see below. The conclusion stands for the SDK's
_features_, but not as a route to the same endpoints over plain `fetch`.

## Events we intend to emit

Where each metric in the Klaviyo account really comes from, as observed in the
account on 2026-09-27. Two pairs have near-identical names, so the id matters.

| Klaviyo metric (id)         | Integration | Fed by                                                                                  | Flows that use it                                 |
| --------------------------- | ----------- | --------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Viewed Product (`RXYrJ4`)   | API         | Web (`_learnq`), theme (Klaviyo app embed), mobile (the SDK)                            | Browse abandonment                                |
| Added to Cart (`W7zpiE`)    | API         | Web, theme (app embed), mobile (the SDK). **Canonical**, see below                      | Cart abandonment                                  |
| Added to Cart (`UNszvd`)    | Shopify     | Shopify's web pixel, theme only. **Not used**, see below                                | none                                              |
| Started Checkout (`SqEBQ9`) | API         | Web (`apps/web`, on the checkout link) and mobile (the SDK). The theme does not emit it | none                                              |
| Checkout Started (`UprmRa`) | Shopify     | Shopify, server-side, from every surface                                                | Abandoned checkout                                |
| Subscribed to List          | Klaviyo     | Web, theme, mobile through the `apps/api` Worker (email capture, below)                 | none (Welcome series triggers on the list itself) |

The theme's Viewed Product and Added to Cart come from Klaviyo's app embed, with
no code from us. The headless surfaces build the same payloads by hand in
`packages/analytics`, which exists precisely so the two cannot drift: its tests
assert against a payload captured from the running theme. A `ProductID` sent as
a Storefront gid rather than a legacy numeric id would produce events that look
correct in Klaviyo and never match a theme-generated one, splitting every
segment in two with no error anywhere.

Two more things the headless payloads keep in step with Klaviyo's Shopify
schema, both wrong until 2026-11-15:

- **Ids.** `ProductID` is the product's id in every event, including
  `AddedItemProductID` and each `Items[].ProductID`; the variant rides beside it
  as `AddedItemVariantID` / `VariantID`. A flow matching a browse to a cart, or
  a product block in an email, keys on the product id.
- **URLs.** `URL`, `AddedItemURL` and `ProductURL` are on the public site
  (`https://www.doublehelixsupplements.co.uk`, web's `siteUrl.origin`), not on
  the `*.myshopify.com` host, which is the password-protected Online Store of a
  development store. The theme's own events link to the Online Store's host,
  which is where a theme shopper is.

For checkout, see "Which checkout metric" below: the flow uses Shopify's
server-side `Checkout Started`, not our `Started Checkout`.

### ⚠️ Which Added to Cart metric

**`W7zpiE` (API) is canonical.** It is the only Added to Cart metric both
sending surfaces feed (web, theme and the app), and Cart
abandonment already triggers on it. Build flows and
segments on it, and never on a sum of the two.

`UNszvd` appeared on 2026-09-21 at 14:43, 14 seconds after its first event. Its
events carry `$extra.standard.event_type: "product_added_to_cart"`, a `shop_id`
and a `Client ID`: the shape of Shopify's Customer Events web pixel, which
Klaviyo's Shopify integration can subscribe to. So it comes from the Shopify
integration, not from the theme's code, and it would fire on any theme. On
2026-09-21 it recorded **two** events for each add, a second apart with
different event ids, and it has recorded nothing since.

Two consequences if it is left on:

- A flow or segment on `UNszvd` sees theme shoppers only.
- Anything that adds the two together counts theme adds two or three times.

It cannot be reproduced from a headless browser: Klaviyo treats automated
browsers as robots and drops their events entirely, including Viewed Product.
Check it from a real browser.

Order and refund events come from Shopify's own Klaviyo integration rather than
from our code. Emitting them ourselves would duplicate what the platform already
does reliably, and duplicated events are worse than missing ones.

## Identity

The hard part, and the reason this is worth doing at all.

### ⚠️ Identity is a precondition for events, not an enhancement

Established empirically on 2026-08-08, and it reshapes the whole plan.

**Klaviyo does not transmit events for an unidentified visitor.** It caches them
in the browser and sends nothing. The `cacheEvent` and `sendCachedEvents`
methods on the onsite global exist for exactly this. Observed:

| State                        | Network                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| Anonymous, event pushed      | **nothing leaves the browser**                                 |
| After `identify`, same event | `POST /client/event-bulk-create/` and `POST /client/profiles/` |

Nothing errors in the anonymous case. The script loads, the `__kla_id` cookie
appears, page-view tracking works, and the activity feed stays empty — which
reads exactly like a broken integration.

**This is not a headless problem.** It applies to the Liquid theme identically:
its automatic `Viewed Product` is cached and unsent for an anonymous browser
too. Any surface, same behaviour.

Two consequences:

1. **Email capture is a dependency, not a follow-on.** Without some way to
   identify a visitor there is nothing to demonstrate, because no event ever
   reaches Klaviyo. This reordered the plan — see Email capture below.
2. **Verifying an event means identifying first.** "Browse the site and check
   the feed" will always show nothing.

### ⚠️ Onsite tracking cannot be verified over plain HTTP

Klaviyo builds its API URLs from the page's own protocol. On an `http://` page
— which `next dev` serves by default — the profile call goes to
`http://a.klaviyo.com` and fails outright, while the event call still succeeds.
The result is the worst kind of half-working: events accepted, no profile to
attach them to, nothing in the feed.

Measured on the same commit, same key, only the scheme differing:

| Endpoint                 | `http://localhost:3100`       | production HTTPS |
| ------------------------ | ----------------------------- | ---------------- |
| `POST /client/profiles/` | **status 0, failed, 0 bytes** | **202**          |
| `POST /client/events/`   | 202, orphaned                 | **202**          |

So **verify on a deployed HTTPS origin, never on `next dev`.** Every local
signal looks healthy meanwhile — script loaded, `__kla_id` set, page-view
tracking working.

`next dev --experimental-https` was tried and did not engage; the Vercel
deployment is the practical test rig.

### ⚠️ Klaviyo silently discards addresses it judges fake

**This is what cost the most time, and it is invisible from the client.**

Klaviyo validates email addresses on the client/Identify path and drops
anything that looks like test data — `@example.com`, `@test.com`, and
addresses containing words like `test`, `invalid` or `fake`. There is **no
public list** of the patterns. The API returns `202` either way.

The decisive evidence is on this very account. Compare two profiles:

| Address                     | Created via                                   | In Klaviyo? |
| --------------------------- | --------------------------------------------- | ----------- |
| `cart-test@example.com`     | Shopify order sync (server-side, private key) | **yes**     |
| `klaviyo-probe@example.com` | `/client/events/` (client-side, public key)   | **no**      |

Same account, same domain, different path. **The server-side integration does
not apply the filter; the client-side one does.** So a store can be full of
`@example.com` profiles from seeded orders while every client-side attempt at
the same domain vanishes.

**When testing, use a plausible address.** Not `@example.com`, and without the
words `test` or `fake` in it.

### Not the cause: domain allow-listing

Worth recording as ruled out, because it is the intuitive first suspicion.
Klaviyo does restrict domains — but only for **forms**, not for events. Onsite
tracking is not scoped to an allow-list, so events from a `*.vercel.app`
origin are not rejected for that reason.

What _is_ domain-bound is the cookie: Klaviyo's onsite tracking is per-subdomain
and does not use third-party cookies. That confirms the identity note above —
the theme and the web app genuinely cannot share an anonymous profile.

### The other silent behaviours in this API

- `202` means _validated and queued_, never _recorded_. There is no response
  that tells you an event was dropped downstream.
- Events are processed asynchronously and take time to surface.
- **Client-side endpoints cannot update an existing profile's identifiers.**
  Klaviyo's own docs: attempts "will return a 202, however the identifier
  field(s) will not be updated." Changing an email needs a private key and a
  server-side call.

### Resolved

Confirmed on 2026-08-08: a probe from a real domain landed, with its `Viewed
Product` attached. The web integration is verified end to end.

The sequence of four silent failures that led here is worth keeping, because
each one looked exactly like the others from the outside — a healthy-looking
page and an empty dashboard:

1. Events pushed to `window.klaviyo` instead of `_learnq`
2. Anonymous visitor, so events were cached and never transmitted
3. `http://localhost`, so the profile call failed while events still 202'd
4. `@example.com`, so the profile was discarded server-side

Only the first was a bug in our code.

## Email capture

Shipped on web (`apps/web/components/email-capture.tsx`) and theme
(`apps/theme/assets/email-capture.js`), sharing payload, validation and
transport through `packages/analytics/src/subscribe.ts` — except the theme,
which reimplements them in plain JavaScript because it ships ES modules with no
build step and cannot import a TypeScript workspace package. Same boundary as
the cart.

Mobile has it too (`apps/mobile/components/email-capture.tsx`), sharing the same
package — see the identity note below for the one part that differs.

**Two steps, and the second is the one that matters:**

| Step                          | Effect                                               |
| ----------------------------- | ---------------------------------------------------- |
| `POST /client/subscriptions/` | Creates the profile, records consent. Durable.       |
| `_learnq.push(["identify"])`  | Tells the script in **this tab** who the visitor is. |

Step 1 alone leaves the session anonymous, so every event cached during it
stays cached. The profile appears in Klaviyo with no history attached, which
reads as a working integration that collects nothing.

### Step 2 has no equivalent on native

There is no `klaviyo.js` in the Expo app, no `__kla_id` cookie, and therefore
nothing caching events and nothing to flush. The identity is held by Klaviyo's
React Native SDK, which `apps/mobile/lib/klaviyo.ts` hands the subscribed
address with `setEmail`, and that is what the app's events (SHO-109) attach to.

So the same two-step shape holds on all three surfaces, but the second step is
a call into someone else's script on two of them and a call into the native
SDK on the third. Worth stating plainly, because "identify" reads like one
mechanism and is in fact two:

| Surface | Identity lives in                | Releases cached events?     |
| ------- | -------------------------------- | --------------------------- |
| Web     | `klaviyo.js` + `__kla_id` cookie | **Yes** — that is the point |
| Theme   | `klaviyo.js` + `__kla_id` cookie | **Yes**                     |
| Mobile  | Klaviyo's native SDK             | Nothing to release          |

Verified by killing the app and cold-starting it: the address survives, which
is the property SHO-109 depends on. ⚠️ On mobile `setEmail` happens only with
tracking consent, as `identify` does on web (see Privacy).

### ⚠️ `/client/` endpoints are browser-only in practice, not just by docs

**Cloudflare blocks them from a native app.** Klaviyo fronts `a.klaviyo.com`
with bot protection, and a React Native `fetch` sends no `Origin`, no `Referer`
and a `CFNetwork/Darwin` user agent — so it is challenged and refused.

The response is not a Klaviyo error at all. It is an HTML interstitial:

```
403  <!DOCTYPE html> … "You are unable to access klaviyo.com" … Ray ID
```

Measured on one machine, one IP, within the same minute:

| Client       | `/client/profiles/` | `/client/subscriptions/` |
| ------------ | ------------------- | ------------------------ |
| Browser      | **202**             | **202**                  |
| React Native | —                   | **403, Cloudflare HTML** |

So it is the shape of the client, not the address of it. Reproduced twice, and
note it did **not** fail on the first attempt hours earlier — Cloudflare's
challenge appears to escalate with repetition, which makes this exactly the
kind of thing that passes a demo and fails a user.

**Consequences:**

1. **SHO-109 cannot be "the same payloads over `fetch`".** The plan said
   `/client/events/` needs no SDK because it is plain HTTP. True of the
   protocol, false of the gateway.
2. Klaviyo's React Native SDK exists **for this reason**, not merely as
   convenience packaging. That reframes it from optional to load-bearing.
3. ⚠️ Do **not** work around this by spoofing a browser user agent. Defeating
   bot protection to reach an endpoint the vendor points elsewhere is both
   wrong and fragile.

**Adopted: Klaviyo's React Native SDK.** Shipped and verified — the native
networking is not challenged by Cloudflare, and identification works from the
app.

No config plugin was needed. `klaviyo-expo-plugin` exists but only automates
**push notification** setup, which this app does not want; autolinking picks
the SDK up through `expo prebuild` exactly as it does Checkout Sheet Kit. The
React Native 0.86 risk did not materialise — pods install and the app builds,
despite the SDK being tested against 0.78.

### ⚠️ But the SDK cannot record consent

`Profile` has no subscriptions field and there is no subscribe method —
identity and events only. This is deliberate on Klaviyo's part, and defensible:
a marketing consent record carries legal weight, so an arbitrary mobile client
is not allowed to write one.

**So mobile identifies through the SDK and subscribes through `apps/api`**, a
Cloudflare Worker that holds a scoped private key and records the consent
server-side ([ADR 0007](adr/0007-mobile-consent-goes-through-a-worker.md)).
The app's email capture posts the address to the Worker and nothing else: the
list, the consent block and the source are the Worker's to set. Consent and
identity are different claims, recorded by different systems, deliberately.

The two routes that were on the table when the SDK's limit was found, and
what became of each:

| Route                                              | Outcome                                                                                                                                                                                                                                      |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Klaviyo in-app forms** (`registerForInAppForms`) | Rejected. Klaviyo's documentation says they cannot be used to collect consent or profile information: display and analytics only.                                                                                                            |
| **Server-side call** from `apps/web`               | Rejected in favour of the Worker. The key would sit in the storefront's environment, the most exposed surface, and the rate limit the route needs is a Worker primitive. The rejection note below is the earlier form of the same objection. |

### Prior recommendation, superseded

The objection that mattered — another native module and another development
build — **this app has already paid**. `@shopify/checkout-sheet-kit` is a
native module, Expo Go is already ruled out, and `expo prebuild` is already the
workflow. One more autolinked module is incremental. No Apple Developer account
is needed either: only push notifications require APNs, and identify and events
do not.

⚠️ Risk worth stating: the SDK is developed and tested against **React Native
0.78**, and this app is on **0.86**. It claims 0.70+ support, but this repo has
twice been bitten by version incompatibilities that failed only at Metro bundle
time with errors naming something else entirely — see ADR 0003 and ADR 0004.
Treat adopting it as a spike with a build-or-don't outcome.

A **server-side proxy** on `apps/web` was considered and rejected. It would
dodge Cloudflare, but it needs a Klaviyo private key with broad account access
sitting behind an unauthenticated public route handler — anyone finding the URL
could write arbitrary profiles and events. Securing that properly means rate
limiting, origin checks and probably app attestation: real work, to reimplement
worse what a supported SDK already does, while coupling the mobile app to the
web deployment.

Until one lands, mobile's form fails honestly: the shopper sees "Something went
wrong at our end", their address is preserved, and the Cloudflare body is
logged in full.

### ⚠️ There is no already-subscribed state

Klaviyo returns `202` with an empty body whether the profile is brand new or has
been on the list for a year — subscription is processed asynchronously, long
after the response is sent. Telling the two apart needs a **private** key and a
server-side lookup, which this project deliberately does not have.

So both surfaces say **"You're on the list"**, which is true either way, rather
than "Thanks for subscribing", which is a claim the API does not support.
`SubscribeResult` has no `already-subscribed` variant for the same reason: a
type should not be able to represent a state you cannot observe.

### Configuration

| Surface | Public key                       | List id                       |
| ------- | -------------------------------- | ----------------------------- |
| Web     | `NEXT_PUBLIC_KLAVIYO_PUBLIC_KEY` | `NEXT_PUBLIC_KLAVIYO_LIST_ID` |
| Theme   | `settings.klaviyo_public_key`    | `settings.klaviyo_list_id`    |

Both values are public by design — the onsite key is scoped to writing events
and subscriptions for one account and is meant to ship in client code, and a
list id names a destination rather than a permission. The theme's live in
`config/settings_data.json` rather than the theme editor, because
`.shopifyignore` does not exclude that file and a `theme push` would overwrite
whatever the editor set.

The theme renders the form only when both are present, so a store without
Klaviyo configured gets a clean footer rather than a form that cannot work.

### ⚠️ A segment's URL also says `/list/`

Only a **list** can be subscribed to. A segment is a dynamic query — a
description of who matches, evaluated continuously — so there is nothing to add
anyone to, and `/client/subscriptions/` rejects it.

Klaviyo files both under _Lists & Segments_, and — the part that costs the time
— **the URL is `www.klaviyo.com/list/<id>` for both.** There is no way to tell
them apart from the browser bar. Checking the URL is a natural instinct and it
gives the wrong answer with total confidence.

What it looks like when you get it wrong:

```
POST /client/subscriptions/  →  400
{"errors":[{"code":"invalid","detail":"List not found",
  "source":{"pointer":"/data/relationships/list"}}]}
```

⚠️ **That message is identical for a segment id and for an id that does not
exist at all** — verified by probing a real segment and an invented `ZZZZZZ`
side by side. So it reads as "wrong account" or "typo" long before it reads as
"that's a segment", which is exactly the wrong trail.

Tell them apart inside Klaviyo instead: a list offers subscribe/unsubscribe
controls and an import button; a segment shows its definition rules and cannot
be added to.

Worth noting what this endpoint got _right_, given the rest of this document.
It is the only part of the integration that reports a real cause: a wrong id
returns a 400 naming the field, where `/client/events/` and `/client/profiles/`
return `202` and discard the data. Both surfaces log the body for that reason —
throwing it away is discarding the only diagnostic Klaviyo offers anywhere.

### Identity, in general

A browser session is anonymous until something identifies it. Klaviyo's onsite
JavaScript maintains its own cookie; the theme and the web app are **different
origins**, so a visitor browsing both is two profiles until an email address
merges them.

Design position:

- Identify on **email capture** and at **checkout**, and nowhere else. Guessing
  earlier produces confidently wrong profiles.
- Accept that pre-identification sessions on different surfaces do not merge.
  Pretending otherwise would mean fabricating a cross-origin identifier, which is
  both fragile and a privacy decision nobody asked us to make.
- Treat the Shopify customer id, not the email, as the join key once one exists —
  emails change.

## Flows

Nine flows are live, read from the account on 2026-10-01. Each email carries
the demo-store notice, except Abandoned checkout and Back in stock
([demo-store.md](demo-store.md) says why).

| Flow               | Trigger                                | Source of the trigger                                       |
| ------------------ | -------------------------------------- | ----------------------------------------------------------- |
| Welcome series     | Added to the newsletter list           | Email capture on every surface                              |
| Browse abandonment | Viewed Product (`RXYrJ4`)              | Ours: web, theme app embed, mobile app                      |
| Cart abandonment   | Added to Cart (`W7zpiE`)               | Ours: web, theme app embed, mobile app                      |
| Abandoned checkout | Checkout Started (`UprmRa`)            | Shopify, server-side, every surface. See the decision below |
| Back in stock      | Subscribed to Back in Stock (`WbRfmD`) | Klaviyo's back-in-stock form                                |
| Post-purchase      | Placed Order (`V2sqtM`)                | Shopify                                                     |
| Replenishment      | Placed Order (`V2sqtM`), after a delay | Shopify                                                     |
| Review request     | Fulfilled Order (`QNzAQc`)             | Shopify                                                     |
| Cancelled order    | Cancelled Order (`WNShYg`)             | Shopify                                                     |

The cart and checkout pair is deliberate. **Cart abandonment** catches a shopper
who added something and never reached checkout; **Abandoned checkout** catches
one who reached checkout and didn't pay. They use different metrics for the
reason below.

The **Recharge subscription flows** (upcoming order, payment failed,
cancelled and the rest) are triggered from Recharge's own metrics, with no code
of ours in the trigger. Eleven have been live since 6 October 2026; see
[Recharge → Klaviyo](integration-recharge.md#recharge--klaviyo-live).

<a id="which-checkout-metric"></a>

### ⚠️ Which checkout metric — and why not ours

Two metrics exist with confusingly similar names, and picking the wrong one
produces a flow that looks correct and covers a third of the traffic.

|                                        | Source                                             | Covers                             | Reliability                                               |
| -------------------------------------- | -------------------------------------------------- | ---------------------------------- | --------------------------------------------------------- |
| `Started Checkout` (ours)              | Client-side: `apps/web`, and the app since SHO-109 | **Web and the app**, not the theme | Blockable — ad blockers, ITP; the app's waits for consent |
| `Checkout Started` (Shopify → Klaviyo) | Server-side, from Shopify                          | **All three surfaces**             | Server-to-server                                          |

**The flow triggers on Shopify's `Checkout Started`.**

This inverts the logic used everywhere else in this project, which is the
interesting part. `Viewed Product` _had_ to be ours, because Shopify has no
idea a headless page was viewed — the platform is blind there. At checkout the
opposite holds: Shopify owns the transaction, observes it from all three
surfaces, and reports it server-side. Our client-side version is strictly worse
on both coverage and reliability.

The rule: **emit your own events where the platform is blind, and use the
platform's where it is not.** Preferring a signal because you built it is the
same instinct that reaches for a familiar primitive over a correct one.

`startedCheckout` in `packages/analytics` is kept regardless, because it
carries **`SellingPlanName` per line** and Shopify's metric does not — which is
the distinction the Recharge work depends on. It is annotated so nobody wires a
flow to it by mistake.

### Testing an abandoned cart is not what it looks like

⚠️ Clicking "Checkout" on any surface does **not** create an abandoned
checkout. Shopify only records one once its checkout page has actually loaded
and captured an email address. A click that never reaches Shopify — or a
navigation that is blocked — produces nothing to abandon.

So triggering this flow for real means: add to cart, follow through to
Shopify's checkout, enter an email at the contact step, then leave without
paying. Anything short of that tests the flow builder, not the flow.

## Recharge → Klaviyo

Subscription lifecycle events into Klaviyo flows: upcoming charge, charge failed,
cancelled. Largely configuration in the Recharge admin.

High value per hour: it produces genuine cross-system behaviour for very little
build, and it is the only part of this integration that demonstrates anything
about systems we do not own. See [Recharge](integration-recharge.md).

## Verification

### The app's events (SHO-109)

The app sends the same three events as web, built by the same functions in
`packages/analytics` and sent through the SDK's `createEvent`:

| Event            | Where                                     | Builder           |
| ---------------- | ----------------------------------------- | ----------------- |
| Viewed Product   | `app/products/[handle].tsx`               | `viewedProduct`   |
| Added to Cart    | `lib/use-purchase.ts`, on a confirmed add | `addedToCart`     |
| Started Checkout | `components/cart-sheet.tsx`               | `startedCheckout` |

- **Names are the shared strings** (`EVENTS`), not the SDK's `EventName` enum.
  The enum's native values are the same strings, and Klaviyo matches a metric
  by name.
- **Each event gets a random `uniqueId`.** Without one the SDK de-duplicates on
  the time to the second, so two adds within a second would record one.
- **`$value` is also sent as the event's `value`**, which is where the Events
  API reads revenue from.
- **Nothing is queued before a choice.** Web holds early events until the
  shopper accepts; the app has no script to drain a queue, so they are dropped.

Not "the code ran". **Events must be visible in Klaviyo's own activity feed**,
and a flow must be observed firing from a real trigger. An integration verified
only by its own logs has not been verified.

## Privacy

Onsite tracking sets a cookie (`__kla_id`) and sends behavioural events. Neither
is strictly necessary, so under PECR both need consent **before** they happen.

| Surface | Tracking consent                                                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Theme   | Klaviyo's app embed defers to Shopify's Customer Privacy API. Nothing we wrote.                                                                               |
| Web     | Our own banner. `klaviyo.js` is not loaded until the shopper accepts. [ADR 0008](adr/0008-headless-tracking-consent-is-our-own.md)                            |
| Mobile  | The app's own banner, one choice for Klaviyo and PostHog. The SDK isn't even initialised until the shopper accepts; withdrawing resets its profile. [SHO-109] |

⚠️ **Tracking consent and marketing consent are different things.** The email
capture form records marketing consent, the right to email someone. The banner
records tracking consent, the right to watch what they browse. One does not
imply the other: a subscriber who declined tracking gets the emails and no
browse or cart-abandonment flows.

This matters when reading numbers. Decliners send none of the client events
above (Viewed Product, Added to Cart, Started Checkout) on any of the three
surfaces, so the browse and cart-abandonment flows count **consenting**
shoppers, not all of them. Decliners are not invisible, though: a subscriber
still has a profile, and Shopify's server-side events (orders, and the
checkouts it sees) arrive whatever the banner said. Comparing surfaces on the
client events is only fair because all three now gate the same way.

Vercel Analytics on the web surface is cookieless and stores nothing on the
device, so it sits outside this entirely.

[SHO-109]: https://linear.app/shopify-project/issue/SHO-109

## Related

- [Recharge](integration-recharge.md) · [Domain model](domain-model.md)
- [Web storefront](surface-web.md) · [Liquid theme](surface-theme.md)
