# Cart limits (Shopify Function)

At most **6 of any one product** per order. Counted per product, so a
one-off and a subscription of the same supplement add up, and so do two sizes.

A cart and checkout validation Function: it runs inside Shopify, so the limit
holds for carts and checkout on web, the app and the Liquid theme, where none
of our code runs at checkout. It doesn't run for POS, orders created through
the Admin API, or subscription renewals. The message is a cart-level error
(Shopify supports no per-line target), and names the product: "You can buy
up to 6 of Magnesium Glycinate in one order."

The limit is `MAX_PER_PRODUCT` in `src/cart_validations_generate_run.ts`.

## Your Daily Pack

A pack line must carry exactly as many ingredients as its size: the
`_blend` property's codes against the variant's `double_helix.blend_size`,
each code well formed and none twice (`isValidBlend`). Web, the app and the
theme check this before adding, but the Storefront API is public, so a cart
built by hand could skip them; this catches it at checkout. The message:
"Your Daily Pack (3 ingredients) doesn't have its ingredients chosen. Remove
it and build it again."

Whether each code is in the range isn't checked: the ingredients are
metaobjects, which a Function's input can't read. See `docs/blend.md`.

Merge this after the blend builder (#189). Before it, the product forms on
web, the app and the theme treat the pack as an ordinary product and add it
without `_blend`, which this rejects at checkout. With it, all three route
the pack through the blend picker, which writes `_blend`.

## Commands

|                       |                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm typegen`        | Types for the input query, from `schema.graphql`                                                |
| `pnpm typecheck`      | typegen, then `tsc`                                                                             |
| `pnpm test`           | Builds the WebAssembly and runs every `tests/fixtures/*.json` through Shopify's function runner |
| `pnpm function:build` | Build only (not `build`, so the repo-wide `turbo build` leaves it alone)                        |

About 290,000 instructions per run against Shopify's 11 million limit.

## Gift prices at checkout

This store reserves nested lines for gifts. After discounts, any non-zero
nested line total blocks checkout, including on a cart opened from an older
storefront link. A standalone shaker can still be bought at its normal price.
Cart edits remain possible so the shopper can remove a gift or its parent.
Revisit this rule before introducing paid nested products.

Enable this validation before publishing gift offers. In a test store, check
that a charged nested gift prevents completion through ordinary checkout and
Shop Pay. Verify the same basket can proceed after the discount reduces the
gift to zero. Keep validation enabled through storefront rollbacks.

## Going live

Built and tested here; not yet on the store. It needs `shopify app deploy`
from `apps/shopify-app`, installing the app on the store, and turning the
validation on under **Settings → Checkout → Checkout rules**.
