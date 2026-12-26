import {
  createCartClient,
  describeError,
  isCartId,
  isTokenExpiring,
  type Cart,
  type StorefrontResult,
} from "@formulate/shopify";
import { cookies } from "next/headers";

import { CONSENT_COOKIE, parseConsent } from "./consent";
import {
  readCustomerId,
  readCustomerTokens,
  rememberCustomerId,
} from "./customer-account";

import { storefront } from "./storefront";

/**
 * Server-side cart access for the web app.
 *
 * The cart id lives in an **httpOnly** cookie, so it is never readable by
 * client JavaScript. That matters more than it looks: the id carries a `?key=`
 * secret that gates the buyer's own email address on the cart (see `isCartId`).
 * Treating it as a bearer token rather than a public identifier is the whole
 * reason this file is server-only.
 *
 * `apps/mobile` reaches the same conclusion by a different route and uses the
 * OS keychain. Neither shares an abstraction with the other — see
 * docs/adr/0005-parity-means-design-not-data.md.
 */

/**
 * Every cart request states the shopper's answer from our banner, so the
 * checkout URL carries it too: refused until they accept. Without it Shopify
 * assumes consent from the server's location (see visitorConsentFor).
 */
export const cartClient = createCartClient(storefront, {
  trackingChoice: async () => parseConsent((await cookies()).get(CONSENT_COOKIE)?.value),
});

const CART_COOKIE = "formulate_cart";

/**
 * Shopify carts expire after roughly ten days of inactivity. Matching that
 * means a stale cookie and a dead cart tend to disappear together, rather than
 * the cookie outliving the cart and producing a silent empty state.
 */
const CART_COOKIE_MAX_AGE = 60 * 60 * 24 * 10;

/**
 * Reads the stored cart id, rejecting anything malformed.
 *
 * The `isCartId` guard is not defensive programming for its own sake. A cart id
 * that has lost its `?key=` still resolves — same lines, same totals, no error —
 * but silently returns null for the buyer's email. Cookies outlive deploys, so
 * one bad value written once would keep coming back long after the bug was
 * fixed. Better to treat it as no cart and start a fresh one.
 */
export const readCartId = async (): Promise<string | null> => {
  const value = (await cookies()).get(CART_COOKIE)?.value;
  return value && isCartId(value) ? value : null;
};

/** Only callable from a Server Action or Route Handler. */
export const writeCartId = async (id: string): Promise<void> => {
  (await cookies()).set(CART_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE,
  });
};

export const clearCartId = async (): Promise<void> => {
  (await cookies()).delete(CART_COOKIE);
};

/**
 * The current cart, or null when there isn't one.
 *
 * Deliberately collapses every failure to null. This is called from the root
 * layout on every request, and a Storefront hiccup should not take the whole
 * site down — an empty cart badge is a far better outcome than an error page on
 * a product listing. Mutations go through Server Actions, which surface their
 * errors properly.
 *
 * A completed cart also resolves to null: Shopify stops returning it once the
 * order is placed, which is exactly how the cart empties itself after checkout
 * without the web app needing a completion callback it never receives.
 */
export const getCart = async (): Promise<Cart | null> => {
  const id = await readCartId();
  if (!id) return null;

  const result = await cartClient.get(id);
  if (!result.ok || !result.data) return null;
  return (await isAnotherBuyersCart(result.data)) ? null : result.data;
};

/**
 * ⚠️ A cart attached to a customer is someone else's unless this browser is
 * signed in as that same customer. Its checkout would open signed in as them,
 * with their saved details, so it's shown as no cart, and the next add starts
 * a fresh one (`cartIdForAdd`). Two ways it happens:
 * - no session: an add to cart that finished after its shopper signed out
 *   wrote the cart id back;
 * - another session: a previous shopper's cart cookie outlived their session,
 *   and attaching it at the next sign-in failed.
 * A session whose customer id isn't known yet (lib/customer-account.ts
 * `rememberCustomerId`) can't prove it owns the cart, so it doesn't;
 * `cartIdForAdd` asks for the id before deciding.
 */
const isAnotherBuyersCart = async (cart: Cart): Promise<boolean> => {
  const owner = cart.buyerIdentity.customer?.id;
  if (!owner) return false;
  if (!(await readCustomerTokens())) return true;
  return owner !== (await readCustomerId());
};

/**
 * The stored cart id for a change to the cart, or null when the stored one is
 * another buyer's (an add then starts a new cart). Asks Shopify whenever there's a cart,
 * signed in or not: a session doesn't make the cart its own. If that fails,
 * the change stops there: the cookie keeps the cart (SHO-122: never lose a cart
 * on a blip), and a cart whose owner wasn't checked isn't touched. A
 * retry checks again.
 *
 * A signed-in shopper whose customer id lookup failed at sign-in would
 * otherwise get a new cart on every add, each one theirs but unprovably so.
 * So the lookup runs again here (a Server Action, which can write the
 * cookie; `getCart` runs while rendering and can't), and if it fails again
 * the add stops the same way, keeping the cart.
 *
 * ⚠️ The remembered email goes with another buyer's cart: it's likely theirs,
 * and the new cart would be created with it.
 */
export const cartIdForAdd = async (): Promise<StorefrontResult<string | null>> => {
  const id = await readCartId();
  if (!id) return { ok: true, data: id };
  const result = await cartClient.get(id);
  if (!result.ok) return result;
  const cart = result.data;
  if (cart?.buyerIdentity.customer?.id && !(await readCustomerId())) {
    const tokens = await readCustomerTokens();
    if (tokens && !(await rememberCustomerId(tokens.accessToken))) {
      return {
        ok: false,
        error: {
          kind: "network",
          message: "the signed-in customer's id couldn't be looked up",
          cause: null,
        },
      };
    }
  }
  if (!cart || !(await isAnotherBuyersCart(cart))) return { ok: true, data: id };
  await clearBuyerEmail();
  return { ok: true, data: null };
};

/**
 * Attaches the stored cart to the customer who has just signed in or renewed
 * their session, so checkout opens signed in, with their saved addresses.
 *
 * ⚠️ Never a cart that already belongs to someone else. Attaching a previous
 * shopper's leftover cart would make this customer its owner, so the check in
 * `isAnotherBuyersCart` would pass and show them the other shopper's basket.
 * It's left alone instead, and the remembered email forgotten, as signing out
 * would have done.
 *
 * ⚠️ The cart cookie stays. Deleting it here would delete whichever cart the
 * browser holds when this answer arrives, and an add in another tab may have
 * replaced this one meanwhile. Nothing shows or uses it: `getCart` hides it,
 * and the next add replaces it (`cartIdForAdd`).
 *
 * When the cart can't be read, or it has an owner and `customerId` is null
 * (the lookup failed), nothing is attached and the cookie stays: it may be
 * this customer's own cart, and `cartIdForAdd` checks again.
 *
 * Failures are logged, not shown: the buyer is signed in either way, and
 * checkout will still ask who they are. Only callable from a Server Action or
 * Route Handler.
 */
export const attachCart = async (
  accessToken: string,
  customerId: string | null,
): Promise<void> => {
  const id = await readCartId();
  if (!id) return;
  const cart = await cartClient.get(id);
  if (!cart.ok) {
    console.error(`[cart] not attached, owner unknown: ${describeError(cart.error)}`);
    return;
  }
  if (!cart.data) return;
  const owner = cart.data.buyerIdentity.customer?.id;
  if (owner && owner !== customerId) {
    if (customerId) await clearBuyerEmail();
    return;
  }
  await claimCart(id, accessToken);
};

const claimCart = async (id: string, customerAccessToken: string): Promise<void> => {
  const attached = await cartClient.setBuyerIdentity(id, { customerAccessToken });
  if (!attached.ok)
    console.error(`[cart] not attached: ${describeError(attached.error)}`);
};

/**
 * The second chance for `attachCart`: when it failed at sign-in, the cart has
 * no owner and checkout would open signed out. An add has just read the cart,
 * so it knows, and tries again. Once attached, later adds find an owner and
 * skip this.
 *
 * ⚠️ Only once this browser knows its customer id. Without it, an owned cart
 * can't be proved theirs, and `getCart` would hide the cart just added to.
 */
export const attachIfUnowned = async (cart: Cart): Promise<void> => {
  if (cart.buyerIdentity.customer) return;
  const tokens = await readCustomerTokens();
  if (!tokens || isTokenExpiring(tokens)) return;
  if (!(await readCustomerId()) && !(await rememberCustomerId(tokens.accessToken)))
    return;
  await claimCart(cart.id, tokens.accessToken);
};

const BUYER_EMAIL_COOKIE = "formulate_buyer_email";

/**
 * The buyer's email, once they have given us one.
 *
 * ⚠️ Exists because the email is known **client-side** (the capture form runs
 * in the browser) while the cart is created **server-side**. Without somewhere
 * to put it, the two never meet, and every cart is created anonymous even for a
 * shopper who signed up thirty seconds earlier.
 *
 * httpOnly like the cart id, and for a weaker but real version of the same
 * reason: it is the shopper's personal data, and nothing in the browser needs
 * to read it back. Same ten-day lifetime, so a stale email and a dead cart
 * expire together.
 */
export const readBuyerEmail = async (): Promise<string | null> =>
  (await cookies()).get(BUYER_EMAIL_COOKIE)?.value ?? null;

/** When a session ends, so the next shopper's cart isn't created with this email. */
export const clearBuyerEmail = async (): Promise<void> => {
  (await cookies()).delete(BUYER_EMAIL_COOKIE);
};

/** Only callable from a Server Action or Route Handler. */
export const writeBuyerEmail = async (email: string): Promise<void> => {
  (await cookies()).set(BUYER_EMAIL_COOKIE, email, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE,
  });
};
