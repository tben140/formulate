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
 * The Ajax API expects line properties as an object. The shared routine
 * builder supplies the Storefront API's list of key/value pairs.
 *
 * @param {ReturnType<typeof import("@theme/routine-quiz-core").routineCartLines>} items
 * @returns {Promise<CartResponse>}
 */
export const addItems = (items) =>
  post("/cart/add.js", {
    items: items.map(({ merchandiseId, quantity, sellingPlanId, attributes }) => ({
      id: merchandiseId,
      quantity,
      ...(sellingPlanId ? { selling_plan: sellingPlanId } : {}),
      ...(attributes?.length
        ? {
            properties: Object.fromEntries(
              attributes.map(({ key, value }) => [key, value]),
            ),
          }
        : {}),
    })),
  });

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
