import { CART_ATTRIBUTE_KEYS, cartAttributes } from "@formulate/analytics";
import {
  createCartClient,
  describeError,
  describeForShopper,
  optimisticCart,
  pendingLineIds,
  type Cart,
  type CartChange,
  type CartLineInput,
  type StorefrontError,
  freeGiftFor,
  giftLineToAdd,
  isNestedLine,
  VariantFreeGiftsQuery,
} from "@formulate/shopify";
import {
  type QueryClient,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { clearCartId, readCartId, writeCartId } from "./cart-storage";
import { readIdentifiedEmail } from "./klaviyo";
import { analyticsDistinctId } from "./product-analytics";
import { storefront } from "./storefront";
import { subscribeToTrackingConsent, trackingConsent } from "./tracking-consent";

/**
 * The cart, as TanStack Query state.
 *
 * These hooks live in the app rather than in `packages/shopify` for the same
 * reason the product queries do: the web app fetches in Server Components and
 * would never call them. What is shared is the cart client, the query documents
 * and the generated types — the part that actually matters.
 *
 * The web app has no equivalent of this file at all. It re-renders the layout
 * after a Server Action and the cart arrives as props; there is no client cache
 * to invalidate. Same feature, genuinely different machinery.
 */

// Every cart request states the app's tracking choice (ADR 0008), so checkout
// gets visitor ids, and the pixel can credit the order, only with consent.
// Still loading counts as not answered, which Shopify is told is refused.
const cartClient = createCartClient(storefront, {
  trackingChoice: () => {
    const choice = trackingConsent();
    return choice === "loading" ? "unset" : choice;
  },
});

/** The new cart's attributes for the custom pixel, with tracking consent only. */
const newCartAttributes = () => {
  const id = analyticsDistinctId();
  return id ? cartAttributes(id, "app") : undefined;
};

const CART_KEY = ["cart"] as const;
const LINE_KEY = ["cart", "line"] as const;

interface LineChange {
  readonly lineId: string;
  readonly quantity: number;
}

/**
 * An Error whose message a shopper can read, with the developer detail logged.
 *
 * These errors surface in the UI, so they carry `describeForShopper` rather
 * than `describeError` — which names transports and ids, and reads as a crash.
 */
const shopperError = (error: StorefrontError): Error => {
  if (__DEV__) console.warn(`[cart] ${describeError(error)}`);
  return new Error(describeForShopper(error));
};

interface GiftResult {
  readonly cart: Cart;
  readonly notice?: string;
  /** We can't tell what the cart holds, so it must be read again. */
  readonly unconfirmed?: true;
}

const GIFT_REJECTED = "Product added. We couldn't add your free gift.";
const GIFT_UNCONFIRMED =
  "Product added. Check your cart before checkout as we couldn't confirm the gift.";

/**
 * The cart without gifts the shopper would pay for, or null when they couldn't
 * be taken off. Nesting doesn't make a gift free; the discount Function does.
 */
const withoutChargedGifts = async (cart: Cart): Promise<Cart | null> => {
  const charged = cart.lines.nodes.filter(
    // Or empty: Shopify keeps a line it had no stock for, at quantity zero.
    (node) =>
      isNestedLine(node) &&
      (node.quantity < 1 || Number(node.cost.totalAmount.amount) !== 0),
  );
  if (charged.length === 0) return cart;
  const removed = await cartClient.removeLines(
    cart.id,
    charged.map((node) => node.id),
  );
  return removed.ok ? removed.data : null;
};

/** For an add whose line had its gift already: that one may still be charged. */
const checkGifts = async (cart: Cart): Promise<GiftResult> => {
  const checked = await withoutChargedGifts(cart);
  if (!checked) return { cart, notice: GIFT_UNCONFIRMED, unconfirmed: true };
  return checked === cart ? { cart } : { cart: checked, notice: GIFT_REJECTED };
};

/**
 * Adds a gift line, and says so when it isn't there afterwards. As web's
 * lib/cart-gift.ts.
 */
const addGiftLine = async (
  cart: Cart,
  line: NonNullable<ReturnType<typeof giftLineToAdd>>,
): Promise<GiftResult> => {
  const added = await cartClient.addLines(cart.id, [line]);
  // A timeout can follow a write that worked, so only Shopify's own refusal
  // proves the gift isn't in the cart.
  if (!added.ok && added.error.kind === "userError")
    return { cart, notice: GIFT_REJECTED };
  if (!added.ok || !added.data)
    return { cart, notice: GIFT_UNCONFIRMED, unconfirmed: true };

  const updated = await withoutChargedGifts(added.data);
  if (!updated) return { cart: added.data, notice: GIFT_UNCONFIRMED, unconfirmed: true };
  const missing = giftLineToAdd(updated.lines.nodes, line.parent.lineId, {
    id: line.merchandiseId,
  });
  return { cart: updated, ...(missing ? { notice: GIFT_REJECTED } : {}) };
};

/** What an add's product gives free, or a failure to find out. */
type GiftLookup = { readonly id: string } | null | "unconfirmed";

/** For an add from a product row, whose query doesn't read gifts. As web's. */
const lookUpGift = async (variantId: string): Promise<GiftLookup> => {
  if (process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED !== "true") return null;
  const found = await storefront.request(VariantFreeGiftsQuery, { ids: [variantId] });
  if (!found.ok) return "unconfirmed";
  const node = found.data.nodes[0];
  return node && "id" in node && node.id === variantId
    ? freeGiftFor(node.product, node)
    : null;
};

/** The add's gift, nested under its line unless that line has it already. */
const giveGift = async (
  cart: Cart,
  parentId: string | undefined,
  gift: GiftLookup,
): Promise<GiftResult> => {
  if (gift === "unconfirmed") return { cart, notice: GIFT_UNCONFIRMED };
  const line = giftLineToAdd(cart.lines.nodes, parentId, gift);
  return line ? addGiftLine(cart, line) : checkGifts(cart);
};

/** What an add returns: the cart, plus a note when fewer were added than asked. */
interface AddToCartResult {
  readonly cart: Cart;
  readonly notice?: string;
  /** Said when the free gift isn't in the cart, or can't be confirmed. */
  readonly giftNotice?: string;
  /**
   * The cart may not match the current consent choice: it changed during the
   * add, or the attributes couldn't be updated. Refetch, which strips them.
   */
  readonly stale?: true;
  /** The gift is in doubt. Show this cart, as the product is in it, and refetch. */
  readonly giftInDoubt?: true;
}

/**
 * Shows the cart a change answered with. A read still running started before
 * it (taking off a charged gift is slow), so its older cart is dropped.
 */
const showCart = async (queryClient: QueryClient, cart: Cart) => {
  await queryClient.cancelQueries({ queryKey: CART_KEY, exact: true });
  queryClient.setQueryData(CART_KEY, cart);
};

/**
 * The current cart, or null when there isn't one.
 *
 * A completed cart resolves to null — Shopify stops returning it once the order
 * is placed. That is how the cart empties itself after checkout, and it is why
 * the stored id is cleared here rather than in a checkout callback the web app
 * never receives.
 */
export const useCart = () => {
  const queryClient = useQueryClient();
  // Shopify rebuilds `checkoutUrl` on every read with the consent stated, so a
  // changed choice refetches the cart rather than checking out on the old one.
  useEffect(
    () =>
      subscribeToTrackingConsent(
        () => void queryClient.invalidateQueries({ queryKey: CART_KEY, exact: true }),
      ),
    [queryClient],
  );
  return useQuery({
    queryKey: CART_KEY,
    queryFn: async (): Promise<Cart | null> => {
      const id = await readCartId();
      if (!id) return null;

      const result = await cartClient.get(id);
      if (!result.ok) throw shopperError(result.error);

      if (!result.data) {
        // Only if it's still the cart we asked about: an add may have made a
        // new one while this ran, and that one must stay reachable.
        if ((await readCartId()) === id) await clearCartId();
        return null;
      }
      // A charged gift an earlier add couldn't take off is tried again here. If
      // it still can't be, the cart shows it with a Remove button.
      const cart = (await withoutChargedGifts(result.data)) ?? result.data;
      // Without consent the cart shouldn't carry the analytics id to the
      // order. This query reruns on every consent change, so a refusal takes
      // it off here. Housekeeping, not the consent control: the order webhook
      // never reads the id (ADR 0012), and the pixel uses it only if the
      // shopper allows analytics in checkout. So a failure here doesn't stop
      // the cart showing; the next run tries again.
      const choice = trackingConsent();
      if (choice === "denied" || choice === "unset") {
        const stripped = await cartClient.removeAttributes(cart, CART_ATTRIBUTE_KEYS);
        if (stripped.ok) return stripped.data;
      }
      return cart;
    },
    // The cart is the one thing a shopper expects to be exactly right, so it is
    // never served stale — unlike the product queries, which cache for a minute.
    staleTime: 0,
  });
};

export const useAddToCart = () => {
  const queryClient = useQueryClient();

  return useMutation({
    // In turn with line changes and other adds: two first adds at once would
    // each create a cart, and the first one's item would be lost.
    scope: { id: "cart-lines" },
    mutationFn: async ({
      giftId,
      ...line
    }: CartLineInput & {
      /**
       * The product's free gift, nested under its line (free-gift.ts); null
       * for none. Left out, it's looked up.
       */
      readonly giftId?: string | null;
    }): Promise<AddToCartResult> => {
      /*
       * A cart created for a shopper we already know carries their email from
       * the start, which is what lets Shopify record an *attributable*
       * abandoned checkout if they leave without buying.
       *
       * The address comes from the Klaviyo SDK rather than local storage — it
       * is the same value the SDK attaches events to, so there is one identity
       * rather than two that can drift. It is only read if a cart is created.
       *
       * ⚠️ Only a cart Shopify says no longer exists is replaced, and within
       * this same add. Any other failure keeps the stored id: the cart is still
       * fine, and clearing it would silently lose everything in it. See
       * `addLinesOrCreate` in packages/shopify (SHO-122).
       */
      const choice = trackingConsent();
      const attributes = newCartAttributes();
      const { result, storedCartGone, notice, attributesFailed } =
        await cartClient.addLinesOrCreate({
          cartId: await readCartId(),
          lines: [line],
          email: readIdentifiedEmail,
          // So checkout can credit the order to this shopper; consent only.
          // Without it, an id added under earlier consent comes off.
          ...(attributes ? { attributes } : { removeAttributes: CART_ATTRIBUTE_KEYS }),
        });

      if (!result.ok) {
        if (storedCartGone) await clearCartId();
        throw shopperError(result.error);
      }

      await writeCartId(result.data.id);

      // Its free gift, nested under the line just added, unless that line has
      // it already (one per line). A gift that can't be added doesn't fail the
      // add: the product is in the cart, which is what the shopper asked for.
      const cart = result.data;
      const addedLine = cart.lines.nodes.find(
        (node) =>
          !isNestedLine(node) &&
          node.merchandise.id === line.merchandiseId &&
          (node.sellingPlanAllocation?.sellingPlan.id ?? "") ===
            (line.sellingPlanId ?? ""),
      );
      const offered =
        giftId === undefined
          ? await lookUpGift(String(line.merchandiseId))
          : giftId
            ? { id: giftId }
            : null;
      const gift = await giveGift(cart, addedLine?.id, offered);

      const stale = attributesFailed || trackingConsent() !== choice;
      return {
        cart: gift.cart,
        ...(notice ? { notice } : {}),
        ...(gift.notice ? { giftNotice: gift.notice } : {}),
        ...(stale ? { stale: true as const } : {}),
        ...(gift.unconfirmed ? { giftInDoubt: true as const } : {}),
      };
    },
    // Every mutation returns the complete cart, so the cache is seeded directly
    // rather than invalidated — no refetch, and no window where the badge and
    // the sheet disagree. Except a stale one: the cart query refetches it and
    // brings its attributes in line with the current choice.
    onSuccess: async ({ cart, stale, giftInDoubt }) => {
      if (!stale) await showCart(queryClient, cart);
      return stale || giftInDoubt
        ? queryClient.invalidateQueries({ queryKey: CART_KEY })
        : undefined;
    },
  });
};

export const useUpdateCartLine = () => {
  const queryClient = useQueryClient();
  /*
   * The last failure of any queued change. `mutation.error` only follows the
   * latest `mutate()`, so a first "+" failing while a second waits would show
   * nothing. Option callbacks run for every change, so the error lives here:
   * set by whichever change fails, cleared by the shopper's next change.
   */
  const [lineError, setLineError] = useState<Error | null>(null);

  const mutation = useMutation({
    mutationKey: LINE_KEY,
    // One at a time: each answer is the whole cart, and a slow early answer
    // must not land after a later one and undo it.
    scope: { id: "cart-lines" },
    mutationFn: async ({ lineId, quantity }: LineChange): Promise<Cart> => {
      const id = await readCartId();
      if (!id) throw new Error("No cart to update.");

      // Quantity zero is how Shopify expresses removal on an update, so the
      // caller never has to choose between two mutations.
      const result = await cartClient.updateLines(id, [{ id: lineId, quantity }]);
      if (!result.ok) throw shopperError(result.error);

      return result.data;
    },
    // Runs when the change is made, even while it waits its turn in the scope.
    onMutate: () => setLineError(null),
    onError: (error) => setLineError(error),
    onSuccess: (cart) => showCart(queryClient, cart),
  });
  return { ...mutation, lineError };
};

/**
 * The cart as the shopper should see it: Shopify's last cart with the line
 * changes still in flight already applied (SHO-52, the shared
 * `optimisticCart`). A failed change drops out of the pending list, so the
 * view returns to Shopify's cart by itself; `useUpdateCartLine().lineError`
 * says why.
 */
export const useOptimisticCart = () => {
  const { data, isPending } = useCart();
  const pending = useMutationState({
    filters: { mutationKey: LINE_KEY, status: "pending" },
    select: (mutation) => mutation.state.variables as LineChange,
  });
  const state = {
    confirmed: data ?? null,
    pending: pending.map((change, index): CartChange =>
      change.quantity > 0
        ? { id: String(index), kind: "update", ...change }
        : { id: String(index), kind: "remove", lineId: change.lineId },
    ),
    error: null,
  };
  return { cart: optimisticCart(state), busy: pendingLineIds(state), isPending };
};

/**
 * Called after checkout completes, so the next read starts a fresh cart. Given
 * the cart that was bought, only that one is cleared: an add made meanwhile may
 * have started a new cart, which mustn't be lost.
 */
export const useClearCart = () => {
  const queryClient = useQueryClient();

  return useMutation({
    scope: { id: "cart-lines" },
    mutationFn: async (boughtId?: string): Promise<boolean> => {
      if (boughtId && (await readCartId()) !== boughtId) return false;
      await clearCartId();
      return true;
    },
    onSuccess: (cleared) => {
      if (cleared) queryClient.setQueryData(CART_KEY, null);
    },
  });
};

/**
 * Attaches the buyer's email to an existing cart.
 *
 * ⚠️ Covers the cart created **before** sign-up. A cart created after it picks
 * the address up in `useAddToCart`; this is the other half, and it is the
 * common case — shoppers usually add to cart and *then* subscribe.
 *
 * Without it, exactly the shoppers we know most about are the ones Shopify
 * cannot attribute an abandoned checkout to.
 *
 * Resolves rather than throwing when there is no cart, and swallows Storefront
 * failures: attribution is an enhancement to a sign-up that has already
 * succeeded, so it must never turn one into a visible error.
 */
export const useIdentifyBuyer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (email: string): Promise<Cart | null> => {
      const trimmed = email.trim();
      const cartId = await readCartId();
      if (!trimmed || !cartId) return null;

      const result = await cartClient.setBuyerIdentity(cartId, { email: trimmed });
      return result.ok ? result.data : null;
    },
    onSuccess: (cart) => {
      if (cart) queryClient.setQueryData(CART_KEY, cart);
    },
    // Deliberately silent — see above.
    onError: () => undefined,
  });
};
