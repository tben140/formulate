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

/**
 * What to say when a gift that was offered isn't in the cart, or "".
 *
 * @param {GiftOutcome["status"] | undefined} outcome
 * @param {DOMStringMap | undefined} labels The status element's translated text.
 */
export const giftNotice = (outcome, labels) => {
  if (outcome === "rejected")
    return labels?.giftRejectedLabel ?? "Product added. We couldn't add your free gift.";
  if (outcome === "unconfirmed")
    return (
      labels?.giftUnconfirmedLabel ??
      "Product added. Check your cart before checkout as we couldn't confirm the gift."
    );
  return "";
};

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
    // One there already may still be charged: an earlier removal can fail.
    if (parent.gift) return checkGift(parent.gift);
    const added = await post("/cart/add.js", {
      items: [{ id: giftId, quantity: 1, parent_line_key: parent.key }],
    });
    // Nesting doesn't make it free; the store's discount does. A gift the
    // shopper would pay for comes straight off again.
    return checkGift(
      added.items?.find((item) => String(item.variant_id) === String(giftId)),
      added,
    );
  } catch (error) {
    // Shopify gave its reason, so the gift isn't in the cart. Anything else
    // (a timeout, a proxy's error page) can follow a write that worked.
    if (error instanceof CartRefusal && error.message) return { status: "rejected" };
    return unconfirmed();
  }
};

/**
 * Whether the gift's line is really free. No line, or no price on it, proves
 * nothing either way, so the drawer is read again.
 *
 * @param {{ key: string, final_line_price?: number } | undefined} gift
 * @param {CartResponse} [cart] The answer it came in, when it added the gift.
 * @returns {Promise<GiftOutcome>}
 */
const checkGift = async (gift, cart) => {
  if (typeof gift?.final_line_price !== "number") return unconfirmed();
  if (gift.final_line_price > 0) return removeChargedGift(gift.key);
  return { status: "none", ...(cart ? { cart } : {}) };
};

/**
 * Takes a charged gift off. If that can't be confirmed, whatever the reason,
 * the gift may still be there, so the drawer is read again to show it.
 *
 * @param {string} key The gift's line.
 * @returns {Promise<GiftOutcome>}
 */
const removeChargedGift = async (key) => {
  try {
    return { status: "rejected", cart: await changeItem(key, 0) };
  } catch {
    return unconfirmed();
  }
};

/** @returns {Promise<GiftOutcome>} */
const unconfirmed = async () => {
  const cart = await readCart();
  return cart ? { status: "unconfirmed", cart } : { status: "unconfirmed" };
};

/**
 * The cart line the product went into, and the gift it has already, if any.
 *
 * @param {string} variantId
 * @param {string} sellingPlanId
 * @param {string} giftId
 * @returns {Promise<{ key: string, gift?: { key: string, final_line_price: number } } | null>}
 */
const giftParent = async (variantId, sellingPlanId, giftId) => {
  const response = await fetch("/cart.js", { headers: { Accept: "application/json" } });
  // Not "no such line": the gift may be there already, so addGift can't say.
  if (!response.ok) throw new Error(`/cart.js: ${response.status}`);
  /** @type {{ items: { key: string, variant_id: number, final_line_price: number, parent_relationship?: { parent_key: string } | null, selling_plan_allocation?: { selling_plan: { id: number } } | null }[] }} */
  const cart = await response.json();
  const parent = cart.items.find(
    (item) =>
      !item.parent_relationship &&
      String(item.variant_id) === String(variantId) &&
      String(item.selling_plan_allocation?.selling_plan.id ?? "") ===
        String(sellingPlanId),
  );
  if (!parent) return null;
  const gift = cart.items.find(
    (item) =>
      item.parent_relationship?.parent_key === parent.key &&
      String(item.variant_id) === String(giftId),
  );
  return { key: parent.key, ...(gift ? { gift } : {}) };
};

/**
 * The drawer as the cart stands now, or null when it can't be read or didn't
 * render: Shopify answers 200 with null for a section that failed.
 *
 * @returns {Promise<CartResponse | null>}
 */
export const readCart = async () => {
  try {
    const response = await fetch(`/?sections=${SECTIONS}`);
    const sections = response.ok ? await response.json() : null;
    return sections?.["cart-drawer"] ? { sections } : null;
  } catch {
    return null;
  }
};

/** The storefront's root, "/" or a locale prefix such as "/fr/". */
const ROOT =
  /** @type {{ Shopify?: { routes?: { root?: string } } }} */ (window).Shopify?.routes
    ?.root ?? "/";

/** Holds a gift warning for the cart page (cart-drawer.js shows it there). */
export const CART_NOTICE_KEY = "cart-notice";

/**
 * For when the drawer can't be trusted: the cart page reads it afresh.
 *
 * @param {string} [notice] Shown on the cart page once it loads.
 */
export const goToCart = (notice) => {
  try {
    if (notice) sessionStorage.setItem(CART_NOTICE_KEY, notice);
  } catch {
    // Storage is off: the cart page still shows what's in the cart.
  }
  location.assign(`${ROOT}cart`);
};

/** Long enough for a slow connection, short of a shopper giving up. */
const ADD_DEADLINE = 20_000;

/**
 * Waits for an add, but not for ever. One that never answers may still have
 * worked, so nothing here says it failed: the cart page shows what happened.
 *
 * @param {Promise<void>} add
 */
export const orGoToCart = async (add) => {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(goToCart()), ADD_DEADLINE);
  });
  try {
    await Promise.race([add, late]);
  } finally {
    clearTimeout(timer);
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
