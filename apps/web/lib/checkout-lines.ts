import { CheckoutLinesQuery, visitorConsentFor, type Cart } from "@formulate/shopify";
import { cookies } from "next/headers";

import { CONSENT_COOKIE, parseConsent } from "@/lib/consent";
import { storefront } from "@/lib/storefront";

interface CheckoutLine {
  id: string;
  quantity: number;
  cost: { totalAmount: { amount: string } };
  sellingPlanAllocation?: object | null;
}

const appendPage = (lines: Map<string, CheckoutLine>, page: readonly CheckoutLine[]) => {
  for (const line of page) {
    if (lines.has(line.id)) return false;
    lines.set(line.id, line);
  }
  return true;
};

interface CartSnapshot {
  id: string;
  totalQuantity: number;
  updatedAt: string;
}

const matchesSnapshot = (current: CartSnapshot, cart: Cart, revision?: string) =>
  current.id === cart.id &&
  current.totalQuantity === cart.totalQuantity &&
  (revision === undefined || current.updatedAt === revision);

export const checkoutLines = async (cart: Cart): Promise<readonly CheckoutLine[]> => {
  const initial = cart.lines.nodes;
  if (initial.length < 100) return initial;

  // Start from the first cursor so all pages share a checked cart revision.
  const visitorConsent = visitorConsentFor(
    parseConsent((await cookies()).get(CONSENT_COOKIE)?.value),
  );
  const readPage = async (after: string | null) => {
    const result = await storefront.request(CheckoutLinesQuery, {
      id: cart.id,
      after,
      visitorConsent,
    });
    return result.ok ? result.data.cart : null;
  };
  const lines = new Map<string, CheckoutLine>();
  let after: string | null = null;
  let revision: string | undefined;
  for (let page = 0; page < 2; page++) {
    const current = await readPage(after);
    if (!current || !matchesSnapshot(current, cart, revision)) return [];
    revision = current.updatedAt;
    if (!appendPage(lines, current.lines.nodes)) return [];
    if (!current.lines.pageInfo.hasNextPage) return [...lines.values()];
    after = current.lines.pageInfo.endCursor ?? null;
    if (!after) return [];
  }
  // Shopify supports 500 lines. Never accept a partial response beyond that limit.
  return [];
};
