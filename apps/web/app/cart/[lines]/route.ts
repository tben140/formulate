import { NextResponse, type NextRequest } from "next/server";

import { isNestedLine, isTokenExpiring, type Cart } from "@formulate/shopify";

import { cartClient } from "@/lib/cart";
import { readCustomerTokens } from "@/lib/customer-account";
import { addEligibleGift } from "@/lib/cart-gift";
import {
  EXPRESS_STOPPED_PARAM,
  EXPRESS_VARIANT_PARAM,
  type ExpressStopped,
} from "@/lib/express-stopped";

/**
 * Cart permalinks for the product page's Shop Pay button: `/cart/{variant
 * id}:{quantity}?payment=shop_pay`, the path Hydrogen's ShopPayButton links
 * to when it's given no checkoutUrl.
 *
 * Why here and not on the store's own domain: Shopify serves permalinks from
 * its online store, which this store keeps behind a password, so a permalink
 * there lands on the password page. This builds the same thing through the
 * Storefront API, the way Hydrogen's own route handler does: a new cart with
 * just these lines (the shopper's cart is untouched), then its checkout, with
 * Shop Pay's query parameters carried across.
 *
 * GET, because it's a link. robots.txt keeps crawlers out (app/robots.ts).
 */

const MAX_LINES = 10;

/** "52871791378744:1,123:2" as cart lines, or null when it isn't one. */
const parseLines = (segment: string) => {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null; // Malformed percent-encoding: not a permalink.
  }
  const parts = decoded.split(",");
  if (parts.length === 0 || parts.length > MAX_LINES) return null;
  const lines = parts.map((part) => {
    const match = /^(\d{1,20}):([1-9]\d{0,2})$/.exec(part);
    return match
      ? {
          merchandiseId: `gid://shopify/ProductVariant/${match[1]}`,
          quantity: Number(match[2]),
        }
      : null;
  });
  return lines.every(Boolean) ? (lines as NonNullable<(typeof lines)[number]>[]) : null;
};

/** Shop Pay's own parameters; anything else is dropped. */
const CARRIED = ["payment", "source", "source_token", "channel"];

/** The page of this site the link was on, if the browser said. */
const pageBehind = (request: NextRequest): URL | null => {
  const referer = request.headers.get("referer");
  const url = referer && URL.canParse(referer) ? new URL(referer) : null;
  return url?.origin === request.nextUrl.origin && !url.pathname.startsWith("/cart/")
    ? url
    : null;
};

/** What a page address calls these lines' variant: only one can be named. */
const variantParam = (lines: readonly { readonly merchandiseId: string }[]) =>
  lines.length === 1 ? (lines[0]?.merchandiseId.split("/").pop() ?? null) : null;

/**
 * Say a gift was refused once, before they pay. Choosing Shop Pay again for the
 * same variant, from the page that said it, goes ahead. Another variant has a
 * gift of its own to hear about. With no page to return to there's nowhere to
 * say it.
 */
const canTell = (source: URL | null, variant: string | null) =>
  source !== null &&
  !(
    source.searchParams.get(EXPRESS_STOPPED_PARAM) === "gift" &&
    source.searchParams.get(EXPRESS_VARIANT_PARAM) === variant
  );

/** Nested lines Shopify would charge for, or can't supply. */
const hasBadGift = (cart: Cart) =>
  cart.lines.nodes.some(
    (line) =>
      isNestedLine(line) &&
      (line.quantity < 1 || Number(line.cost.totalAmount.amount) !== 0),
  );

const primaryLine = (cart: Cart, id: string) =>
  cart.lines.nodes.find((line) => !isNestedLine(line) && line.merchandise.id === id);

/**
 * Gifts go on separately, so a refused one never loses the primary basket.
 * Null when one couldn't be confirmed: the cart can't be trusted then.
 */
const addGifts = async (basket: Cart, ids: Iterable<string>) => {
  let cart = basket;
  let refused = false;
  for (const id of ids) {
    const gift = await addEligibleGift(cart, primaryLine(cart, id)?.id, id, null);
    if (gift.status === "unconfirmed") return null;
    refused ||= gift.status === "rejected";
    cart = gift.cart;
  }
  return { cart, refused };
};

export const GET = async (
  request: NextRequest,
  { params }: { params: Promise<{ lines: string }> },
) => {
  const lines = parseLines((await params).lines);
  if (!lines) return NextResponse.redirect(new URL("/", request.url), 303);

  const source = pageBehind(request);
  const variant = variantParam(lines);

  // Back where they were, with the reason (components/express-stopped-notice.tsx).
  const recover = (reason: ExpressStopped) => {
    const target = new URL(source ?? new URL("/", request.url));
    target.searchParams.set(EXPRESS_STOPPED_PARAM, reason);
    // The page forgets the choice when it reloads, and "choose Shop Pay again"
    // would then buy the default variant (components/add-to-cart-form.tsx).
    target.searchParams.delete(EXPRESS_VARIANT_PARAM);
    if (source && variant) target.searchParams.set(EXPRESS_VARIANT_PARAM, variant);
    return NextResponse.redirect(target, 303);
  };

  // Consolidate duplicate ids before checking the quantities Shopify accepted.
  const quantities = new Map<string, number>();
  for (const { merchandiseId, quantity } of lines) {
    quantities.set(merchandiseId, (quantities.get(merchandiseId) ?? 0) + quantity);
  }
  const { result, notice } = await cartClient.addLinesOrCreate({
    cartId: null,
    lines: Array.from(quantities, ([merchandiseId, quantity]) => ({
      merchandiseId,
      quantity,
    })),
    customerAccessToken: async () => {
      // Top-level links can carry the session cookie even from another site.
      // Browsers without Fetch Metadata still get a guest checkout.
      if (request.headers.get("sec-fetch-site") !== "same-origin") return null;
      const tokens = await readCustomerTokens();
      return tokens && !isTokenExpiring(tokens) ? tokens.accessToken : null;
    },
  });
  if (!result.ok || !result.data) return recover("failed");
  if (notice) return recover("stock");
  const complete = (cart: Cart) =>
    Array.from(quantities).every(
      ([id, quantity]) => primaryLine(cart, id)?.quantity === quantity,
    );
  if (!complete(result.data)) return recover("stock");

  const gifts = await addGifts(result.data, quantities.keys());
  if (!gifts) return recover("failed");
  const { cart, refused } = gifts;
  if (!cart.checkoutUrl || !complete(cart) || hasBadGift(cart)) return recover("failed");
  if (refused && canTell(source, variant)) return recover("gift");

  const checkout = new URL(cart.checkoutUrl);
  for (const name of CARRIED) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) checkout.searchParams.set(name, value);
  }
  return NextResponse.redirect(checkout, 303);
};
