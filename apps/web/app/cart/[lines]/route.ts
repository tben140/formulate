import { NextResponse, type NextRequest } from "next/server";

import { isNestedLine, isTokenExpiring, type Cart } from "@formulate/shopify";

import { cartClient } from "@/lib/cart";
import { readCustomerTokens } from "@/lib/customer-account";
import { addEligibleGift } from "@/lib/cart-gift";
import { EXPRESS_STOPPED_PARAM, type ExpressStopped } from "@/lib/express-stopped";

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

export const GET = async (
  request: NextRequest,
  { params }: { params: Promise<{ lines: string }> },
) => {
  const lines = parseLines((await params).lines);
  if (!lines) return NextResponse.redirect(new URL("/", request.url), 303);

  // Back where they were, with the reason (components/express-stopped-notice.tsx).
  const recover = (reason: ExpressStopped) => {
    const source = request.headers.get("referer");
    const url = source && URL.canParse(source) ? new URL(source) : null;
    const target =
      url && url.origin === request.nextUrl.origin && !url.pathname.startsWith("/cart/")
        ? url
        : new URL("/", request.url);
    target.searchParams.set(EXPRESS_STOPPED_PARAM, reason);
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
  let cart: Cart = result.data;
  const primary = (id: string) =>
    cart.lines.nodes.find((line) => !isNestedLine(line) && line.merchandise.id === id);
  const complete = () =>
    Array.from(quantities).every(([id, quantity]) => primary(id)?.quantity === quantity);
  if (!complete()) return recover("stock");

  // Add gifts separately so a rejected gift never loses the primary basket.
  for (const id of quantities.keys()) {
    const gift = await addEligibleGift(cart, primary(id)?.id, id, null);
    if (gift.status === "unconfirmed") return recover("failed");
    cart = gift.cart;
  }
  if (
    !cart.checkoutUrl ||
    !complete() ||
    cart.lines.nodes.some(
      (line) =>
        isNestedLine(line) &&
        (line.quantity < 1 || Number(line.cost.totalAmount.amount) !== 0),
    )
  )
    return recover("failed");

  const checkout = new URL(cart.checkoutUrl);
  for (const name of CARRIED) {
    const value = request.nextUrl.searchParams.get(name);
    if (value) checkout.searchParams.set(name, value);
  }
  return NextResponse.redirect(checkout, 303);
};
