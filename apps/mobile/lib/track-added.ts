import {
  EVENTS,
  PRODUCT_EVENTS,
  addedToCart,
  addedToCartProperties,
} from "@formulate/analytics";
import { isNestedLine, ONE_TIME, type Cart } from "@formulate/shopify";

import { trackEvent } from "./klaviyo";
import { analytics } from "./product-analytics";
import { SITE_ORIGIN } from "./site";

/**
 * Reports a confirmed add, from the product screen or a product row: the line
 * it landed in, with the units it added. Not for an add that stock cut short:
 * Shopify doesn't say how many went in, so reporting it could over-count.
 */
export const trackAdded = (
  cart: Cart,
  added: {
    readonly variantId: string;
    readonly planId?: string;
    readonly quantity: number;
  },
): void => {
  const line = cart.lines.nodes.find(
    (l) =>
      // The same variant can also be there as a free gift, at no charge.
      !isNestedLine(l) &&
      "id" in l.merchandise &&
      l.merchandise.id === added.variantId &&
      (l.sellingPlanAllocation?.sellingPlan.id ?? ONE_TIME) ===
        (added.planId ?? ONE_TIME),
  );
  if (!line) return;
  // PostHog's product_added_to_cart (SHO-87), at the price actually charged.
  const properties = addedToCartProperties(line, added.quantity);
  if (properties) analytics()?.capture(PRODUCT_EVENTS.addedToCart, properties);
  // Klaviyo's Added to Cart (SHO-109), built exactly as web builds it.
  if ("product" in line.merchandise)
    trackEvent(EVENTS.addedToCart, addedToCart(cart, line, SITE_ORIGIN, added.quantity));
};
