"use server";

import {
  describeError,
  describeForShopper,
  type Cart,
  type CartLineInput,
} from "@formulate/shopify";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import {
  cartClient,
  clearCartId,
  readBuyerEmail,
  readCartId,
  writeBuyerEmail,
  writeCartId,
} from "@/lib/cart";
import { SEEN_COOKIE, cookieOptions, isCampaignHandle } from "@/lib/campaign";

/**
 * Cart mutations, as Server Actions.
 *
 * Every one of these runs on the server, which is what lets the cart id stay in
 * an httpOnly cookie — a client-side cart would have to hand the id to the
 * browser, and that id carries a secret (see lib/cart.ts).
 *
 * They all `revalidatePath("/", "layout")` because the cart is rendered in the
 * root layout, so the drawer and the header count update everywhere at once
 * without either of them fetching anything.
 */

/**
 * ⚠️ A `"use server"` module may export **async functions and nothing else**.
 *
 * A `const` here — even something as innocuous as an initial-state object —
 * fails at runtime with:
 *
 *     A "use server" file can only export async functions, found object.
 *
 * Nothing catches it first: `tsc`, ESLint and `next build` all pass, and the
 * error only appears when a request actually reaches the module. Types are the
 * exception, since they are erased before this rule is applied — so the
 * interface below is fine and the idle value lives with its consumer.
 */
export interface CartActionState {
  readonly status: "idle" | "success" | "error";
  /**
   * Shown to the shopper: an error on failure, or on success a note that fewer
   * were added than asked for (see `notice` in packages/shopify). Always
   * shopper-facing text — never `describeError`, which is for logs.
   */
  readonly message?: string;
  /**
   * Bumped on every successful add.
   *
   * The drawer opens in response to this changing rather than to
   * `status === "success"`, because adding the same product twice leaves the
   * status identical and the second add would not reopen a drawer the shopper
   * had closed.
   */
  readonly token?: number;
  /**
   * The cart as it stands after a successful add.
   *
   * Returned so the client can build the Klaviyo `Added to Cart` payload
   * without a second request. It has to be built client-side regardless —
   * Klaviyo onsite is a browser API and this action runs on the server — so
   * handing back the data is cheaper than making the client refetch it.
   */
  readonly cart?: Cart;
  /** Line key of the item just added, so the event can name it. */
  readonly addedLineId?: string;
  /** How many this add asked for, for analytics (not the line's new total). */
  readonly addedQuantity?: number;
}

const revalidate = () => revalidatePath("/", "layout");

/**
 * Adds a line, creating the cart on first use.
 *
 * Takes FormData rather than typed arguments so the form works through
 * `useActionState`, and — more usefully — so the markup degrades: a plain
 * submit still posts the right fields.
 */
export const addToCart = async (
  _previous: CartActionState,
  formData: FormData,
): Promise<CartActionState> => {
  const merchandiseId = String(formData.get("merchandiseId") ?? "");
  const sellingPlanId = String(formData.get("sellingPlanId") ?? "");
  const quantity = Number(formData.get("quantity") ?? 1);

  if (!merchandiseId) {
    return { status: "error", message: "Choose an option before adding to the cart." };
  }

  const line: CartLineInput = {
    merchandiseId,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
    // Empty string means one-time purchase. Passing "" through would be read as
    // a selling plan id and rejected.
    ...(sellingPlanId ? { sellingPlanId } : {}),
  };

  /*
   * A cart created for a shopper we already know carries their email from the
   * start. That is what lets Shopify record an *attributable* abandoned
   * checkout if they leave without buying — see `create` in packages/shopify.
   *
   * ⚠️ Only a cart Shopify says no longer exists is replaced, and it is
   * replaced within this same add. Any other failure keeps the cookie: the
   * cart is still fine, and clearing it would silently lose everything in it.
   * See `addLinesOrCreate` and `isCartGone` in packages/shopify (SHO-122).
   */
  const { result, storedCartGone, notice } = await cartClient.addLinesOrCreate({
    cartId: await readCartId(),
    lines: [line],
    email: readBuyerEmail,
  });

  if (!result.ok) {
    if (storedCartGone) await clearCartId();
    // The detail for whoever reads the logs; the shopper gets something
    // they can act on, not "Storefront rejected the operation: …gid://…".
    console.error(`[cart] add failed: ${describeError(result.error)}`);
    return { status: "error", message: describeForShopper(result.error) };
  }

  await writeCartId(result.data.id);
  const cart = await tagSeenCampaign(result.data);
  revalidate();

  // The line Shopify actually created for this merchandise + selling plan
  // combination — not necessarily the last one, since adding to an existing
  // line increments it in place rather than appending.
  const addedLine = cart.lines.nodes.find(
    (line) =>
      line.merchandise.id === merchandiseId &&
      (line.sellingPlanAllocation?.sellingPlan.id ?? "") === sellingPlanId,
  );

  return {
    status: "success",
    ...(notice ? { message: notice } : {}),
    token: Date.now(),
    cart,
    addedLineId: addedLine?.id,
    addedQuantity: line.quantity ?? 1,
  };
};

/**
 * Tags the cart with the campaign whose page this browser last saw
 * (`_campaign`, SHO-169), so `campaigns report` counts the order even
 * without the campaign's discount, such as a tiered offer just missed. A
 * failure keeps the untagged cart: attribution never costs an add.
 */
const tagSeenCampaign = async (cart: Cart): Promise<Cart> => {
  const handle = (await cookies()).get(SEEN_COOKIE)?.value ?? "";
  if (!isCampaignHandle(handle)) return cart;
  const tagged = await cartClient.tagCampaign(cart, handle).catch((error: unknown) => {
    console.error(`[cart] campaign tag failed: ${String(error)}`);
    return null;
  });
  if (tagged && !tagged.ok)
    console.error(`[cart] campaign tag failed: ${describeError(tagged.error)}`);
  return tagged?.ok ? tagged.data : cart;
};

/**
 * A campaign page was seen (SHO-169): remember it for a week, and tag the
 * cart now if there is one. Called from the campaign page; see
 * components/campaign-seen.tsx.
 */
export const markCampaignSeen = async (handle: string): Promise<void> => {
  if (!isCampaignHandle(handle)) return;
  (await cookies()).set(SEEN_COOKIE, handle, cookieOptions(7 * 24 * 60 * 60));
  const cartId = await readCartId();
  if (!cartId) return;
  const current = await cartClient.get(cartId);
  if (current.ok && current.data) {
    const tagged = await tagSeenCampaign(current.data);
    if (tagged !== current.data) revalidate();
  }
};

/** What a line update or removal reports back: nothing, or why it failed. */
export interface CartLineResult {
  readonly message?: string;
}

export const updateCartLine = async (formData: FormData): Promise<CartLineResult> => {
  const id = String(formData.get("lineId") ?? "");
  const quantity = Number(formData.get("quantity") ?? 0);
  const cartId = await readCartId();
  if (!cartId || !id) return { message: "Your cart couldn't be found. Please refresh." };

  // Quantity zero is how Shopify expresses removal on an update, so there is no
  // need for the caller to decide which mutation to use.
  const result = await cartClient.updateLines(cartId, [{ id, quantity }]);
  revalidate();
  if (result.ok) return {};
  // The drawer has already shown the change (SHO-52); this tells it to undo.
  console.error(`[cart] update failed: ${describeError(result.error)}`);
  return { message: describeForShopper(result.error) };
};

export const removeCartLine = async (formData: FormData): Promise<CartLineResult> => {
  const lineId = String(formData.get("lineId") ?? "");
  const cartId = await readCartId();
  if (!cartId || !lineId)
    return { message: "Your cart couldn't be found. Please refresh." };

  const result = await cartClient.removeLines(cartId, [lineId]);
  revalidate();
  if (result.ok) return {};
  console.error(`[cart] remove failed: ${describeError(result.error)}`);
  return { message: describeForShopper(result.error) };
};

/**
 * Records the buyer's email and attaches it to their cart.
 *
 * Called after a successful newsletter sign-up, which is the moment an
 * anonymous session becomes a known shopper. Two things happen, and both
 * matter:
 *
 * 1. The address is stored, so a cart created **later** starts out attributed.
 * 2. If a cart already exists, it is updated, so a cart created **earlier** is
 *    not left anonymous.
 *
 * Without the second, the common case fails: shoppers usually add to cart
 * before they subscribe.
 *
 * ⚠️ Deliberately silent on failure. This is an enhancement to attribution, not
 * something the shopper asked for — a Storefront hiccup must not turn a
 * successful sign-up into a visible error. The subscription itself is already
 * recorded by the time this runs.
 */
export const identifyBuyer = async (email: string): Promise<void> => {
  const trimmed = email.trim();
  if (!trimmed) return;

  await writeBuyerEmail(trimmed);

  const cartId = await readCartId();
  if (!cartId) return;

  await cartClient.setBuyerIdentity(cartId, { email: trimmed });
  revalidate();
};
