import type { Cart } from "@formulate/shopify";

/** The cart as client components get it. */
export type ClientCart = Pick<Cart, "checkoutUrl" | "totalQuantity" | "cost" | "lines">;

/**
 * The parts of a cart the browser needs.
 *
 * ⚠️ Props and Server Action results are serialised into the page. The whole
 * cart would put its id there, secret key included, which the httpOnly cookie
 * exists to keep from scripts, and the signed-in customer's id with it. Fields
 * are named rather than removed, so one added to the query stays on the server
 * until it's wanted here.
 */
export const toClientCart = ({
  checkoutUrl,
  totalQuantity,
  cost,
  lines,
}: Cart): ClientCart => ({ checkoutUrl, totalQuantity, cost, lines });
