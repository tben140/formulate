/**
 * The AJAX Cart API, wrapped.
 *
 * This surface does NOT use packages/shopify. The Online Store already owns
 * cart state in its own cookie, so the Storefront Cart API would mean running a
 * second, parallel cart alongside the one Shopify is already keeping — with two
 * sets of ids and no way to reconcile them at checkout.
 *
 * See docs/adr/0005-parity-means-design-not-data.md: parity is the design
 * system, not the data layer.
 *
 * Every call asks for `sections` and gets rendered Liquid back. That is what
 * keeps the drawer's markup in `sections/cart-drawer.liquid` rather than
 * duplicated as template strings here — the same reason the rest of the theme
 * has no client-side rendering.
 *
 * @typedef {Object} CartResponse
 * @property {Record<string, string>} [sections] Rendered section HTML by id.
 * @property {string} [description] Shopify's error message, when it errors.
 * @property {number} [status] Present only on errors.
 * @property {{ key: string, variant_id: number, final_line_price: number }[]} [items]
 *   The lines just added, from /cart/add.js.
 */

/**
 * What became of a free gift. `none`: there was nothing to add, or it was
 * added. `rejected`: it was due and the cart doesn't have it. `unconfirmed`:
 * we can't tell. `cart` is there when the drawer must be redrawn.
 *
 * @typedef {{ status: "none" | "rejected" | "unconfirmed", cart?: CartResponse }} GiftOutcome
 */

/** Sections re-rendered after every mutation. */
const SECTIONS = "cart-drawer";

/**
 * Shopify refused the change. Its message is Shopify's reason, written for
 * shoppers, or empty when there is none. Anything else a cart call throws (a
 * network failure, say) is not a refusal, and its message is not for shoppers.
 */
export class CartRefusal extends Error {
  /** @override */
  name = "CartRefusal";
}

/**
 * @param {string} url
 * @param {Record<string, unknown>} body
 * @returns {Promise<CartResponse>}
 * @throws {CartRefusal} When Shopify refuses the change — sold out, quantity
 *   rules.
 */
const post = async (url, body) => {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ ...body, sections: SECTIONS }),
  });

  /** @type {CartResponse} */
  let data;
  try {
    data = await response.json();
  } catch (error) {
    // A failed response with an empty or non-JSON body (a proxy's error
    // page, say): no reason to show, so the caller shows its own translated
    // line rather than the parser's message.
    if (!response.ok) throw new CartRefusal("");
    throw error;
  }

  if (!response.ok) {
    /*
     * Shopify puts the human-readable reason in `description` and a repeat of
     * the HTTP status in `message`. `description` is the one worth showing a
     * shopper: "All 3 Ski Wax are in your cart." rather than "422".
     */
    throw new CartRefusal(data.description || "");
  }

  return data;
};

/**
 * @param {string} variantId
 * @param {number} quantity
 * @param {string} [sellingPlanId] Omit or pass empty for a one-time purchase.
 * @returns {Promise<CartResponse>}
 */
export const addItem = (variantId, quantity, sellingPlanId) =>
  post("/cart/add.js", {
    items: [
      {
        id: variantId,
        quantity,
        // Shopify rejects `selling_plan: ""`, so the key is omitted entirely
        // rather than sent empty.
        ...(sellingPlanId ? { selling_plan: sellingPlanId } : {}),
      },
    ],
  });

/**
 * Adds a product line's free gift, nested under it, unless the line already
 * has it: one per line (packages/shopify/src/free-gift.ts). Finds the line the
 * product just went into, which may be an existing one Shopify added to.
 *
 * @param {string} variantId The product just added.
 * @param {string} sellingPlanId Its plan, or "" for one-time.
 * @param {string} giftId The gift variant.
 * @returns {Promise<GiftOutcome>}
 */
export const addGift = async (variantId, sellingPlanId, giftId) => {
  try {
    const parent = await giftParent(variantId, sellingPlanId, giftId);
    if (!parent) return { status: "rejected" };
    if (parent.hasGift) return { status: "none" };
    const added = await post("/cart/add.js", {
      items: [{ id: giftId, quantity: 1, parent_line_key: parent.key }],
    });
    // Nesting doesn't make it free; the store's discount does. A gift the
    // shopper would pay for comes straight off again.
    const charged = added.items?.find(
      (item) => String(item.variant_id) === String(giftId) && item.final_line_price > 0,
    );
    return charged
      ? { status: "rejected", cart: await changeItem(charged.key, 0) }
      : { status: "none", cart: added };
  } catch (error) {
    // Shopify gave its reason, so the gift isn't in the cart. Anything else
    // (a timeout, a proxy's error page) can follow a write that worked.
    if (error instanceof CartRefusal && error.message) return { status: "rejected" };
    const cart = await readCart();
    return cart ? { status: "unconfirmed", cart } : { status: "unconfirmed" };
  }
};

/**
 * The cart line the product went into, and whether it has its gift already.
 *
 * @param {string} variantId
 * @param {string} sellingPlanId
 * @param {string} giftId
 * @returns {Promise<{ key: string, hasGift: boolean } | null>}
 */
const giftParent = async (variantId, sellingPlanId, giftId) => {
  const response = await fetch("/cart.js", { headers: { Accept: "application/json" } });
  if (!response.ok) return null;
  /** @type {{ items: { key: string, variant_id: number, parent_relationship?: { parent_key: string } | null, selling_plan_allocation?: { selling_plan: { id: number } } | null }[] }} */
  const cart = await response.json();
  const parent = cart.items.find(
    (item) =>
      !item.parent_relationship &&
      String(item.variant_id) === String(variantId) &&
      String(item.selling_plan_allocation?.selling_plan.id ?? "") ===
        String(sellingPlanId),
  );
  if (!parent) return null;
  const hasGift = cart.items.some(
    (item) =>
      item.parent_relationship?.parent_key === parent.key &&
      String(item.variant_id) === String(giftId),
  );
  return { key: parent.key, hasGift };
};

/**
 * The drawer as the cart stands now, or null when it can't be read.
 *
 * @returns {Promise<CartResponse | null>}
 */
const readCart = async () => {
  try {
    const response = await fetch(`/?sections=${SECTIONS}`);
    return response.ok ? { sections: await response.json() } : null;
  } catch {
    return null;
  }
};

/**
 * Changes a line's quantity. Zero removes it, so there is no separate remove
 * call to keep in step.
 *
 * @param {string} lineKey Shopify's line key, not the variant id — the same
 *   variant can appear twice with different selling plans.
 * @param {number} quantity
 * @returns {Promise<CartResponse>}
 */
export const changeItem = (lineKey, quantity) =>
  post("/cart/change.js", { id: lineKey, quantity });
