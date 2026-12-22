"use client";

import {
  EVENTS,
  PRODUCT_EVENTS,
  cartViewedProperties,
  checkoutStartedProperties,
  startedCheckout,
} from "@formulate/analytics";

import {
  cartRenewalTerms,
  formatMoney,
  initialOptimisticCart,
  isNestedLine,
  optimisticCart,
  optimisticCartReducer,
  pendingLineIds,
  packSize,
  supplyLabel,
  planDisplayName,
  supplyUnits,
  type Cart,
  type CartChange,
  type CartSuggestion,
} from "@formulate/shopify";
import {
  Suspense,
  use,
  useEffect,
  useOptimistic,
  useState,
  useRef,
  useSyncExternalStore,
} from "react";

import { removeCartLine, updateCartLine } from "@/app/actions/cart";
import { track } from "@/lib/klaviyo";
import { analytics } from "@/lib/product-analytics";

import { CART_DRAWER_TITLE_ID, useCartUi } from "./cart-provider";
import { FreeShippingBar } from "./free-shipping-bar";
import { CartSuggestions, type StartAdd } from "./cart-suggestions";
import { ShopPayButton } from "./shop-pay-button";
/**
 * The slide-in cart.
 *
 * Built on the native `<dialog>` element, which is doing a lot of unglamorous
 * work for free and correctly:
 *
 *   - focus is trapped inside while open, and returned to the trigger on close
 *   - Escape closes it
 *   - the rest of the page becomes inert, so a screen reader cannot wander into
 *     content the sighted user cannot see
 *   - `::backdrop` is a real pseudo-element, not a div pretending to be one
 *
 * Hand-rolling any of that is where accessible drawers usually go wrong. The
 * only thing added on top is the slide, which is pure CSS in globals.css.
 */
/**
 * A line's quantity field. It stays mounted while the quantity changes, so a
 * shopper who pressed Enter keeps focus; a rolled-back change still resets
 * what it shows.
 */
const QuantityInput = ({ id, quantity }: { id: string; quantity: number }) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.value = String(quantity);
  }, [quantity]);
  return (
    <input
      ref={ref}
      id={id}
      name="quantity"
      type="number"
      min={0}
      defaultValue={quantity}
      className="w-16 rounded-md border border-border px-2 py-1 text-sm"
    />
  );
};

type Suggestions = readonly CartSuggestion[] | Promise<readonly CartSuggestion[]>;

const DrawerAlert = ({ message }: { readonly message: string | null }) =>
  message ? (
    <p role="alert" className="border-b border-border px-4 py-2 text-sm text-danger">
      {message}
    </p>
  ) : null;

/** Suggestions given as a promise render when it settles, never holding the drawer. */
const SuggestionsWhenReady = ({
  suggestions,
  onAdd,
}: {
  suggestions: Suggestions;
  onAdd: StartAdd;
}) => (
  <CartSuggestions
    onAdd={onAdd}
    suggestions={
      Array.isArray(suggestions)
        ? suggestions
        : use(suggestions as Promise<readonly CartSuggestion[]>)
    }
  />
);

// Shopify requires an absolute URL. A preview's canonical siteOrigin points
// at production, whose cookie may identify a completely different basket.
const subscribeOrigin = () => () => {};
const browserOrigin = () => window.location.origin;
const serverOrigin = () => null;

interface CheckoutLinksProps {
  readonly reference: string;
  readonly cart: Cart;
  readonly siteOrigin: string;
}

const CheckoutLinks = ({ cart, siteOrigin, reference }: CheckoutLinksProps) => {
  const origin = useSyncExternalStore(subscribeOrigin, browserOrigin, serverOrigin);
  // The drawer is on every page: Shop Pay loads once it has been opened.
  const { open } = useCartUi();
  const href = `/checkout?basket=${reference}`;
  /*
   * Shop Pay checkouts are recorded the same way as Checkout. The button takes
   * no handlers of its own; a click (or Enter, which clicks a link) reaches its
   * wrapper from the shadow root, so the listener sits there.
   */
  const shopPay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = shopPay.current;
    if (!element || !cart) return;
    const record = () => {
      track(EVENTS.startedCheckout, startedCheckout(cart, siteOrigin));
      analytics()?.capture(
        PRODUCT_EVENTS.checkoutStarted,
        checkoutStartedProperties(cart),
      );
    };
    element.addEventListener("click", record);
    return () => element.removeEventListener("click", record);
  }, [cart, siteOrigin, origin, open]);
  return (
    <>
      <a
        href={href}
        // The local handoff redirects to Shopify, so record before navigating.
        // Klaviyo's onsite script queues and flushes, which is what makes
        // a beacon unnecessary here.
        onClick={() => {
          track(EVENTS.startedCheckout, startedCheckout(cart, siteOrigin));
          analytics()?.capture(
            PRODUCT_EVENTS.checkoutStarted,
            checkoutStartedProperties(cart),
          );
        }}
        className="block rounded-md bg-brand-600 px-4 py-3 text-center text-sm font-semibold text-surface hover:bg-brand-700"
      >
        Checkout
      </a>

      {/* Subscription buyers need Shopify's full renewal disclosures. */}
      {open && origin && oneTimeOnly(cart) ? (
        <div ref={shopPay} className="mt-2">
          <ShopPayButton
            checkoutUrl={new URL(href, origin).href}
            width="100%"
            borderRadius="8px"
          />
        </div>
      ) : null}
    </>
  );
};

/** False too when some lines didn't load: one of those may be a subscription. */
const oneTimeOnly = (cart: Cart) =>
  !cart.lines.nodes.some((line) => line.sellingPlanAllocation) &&
  cart.lines.nodes.reduce((sum, line) => sum + line.quantity, 0) === cart.totalQuantity;

/**
 * `suggestions` may be a promise: the layout passes the Storefront request
 * unawaited, so the drawer (and checkout) is usable as soon as the cart is
 * known, and the optional suggestions fill in when they arrive.
 */
export const CartDrawer = ({
  cart,
  reference,
  suggestions = [],
}: {
  cart: Cart | null;
  reference: string;
  suggestions?: Suggestions;
}) => {
  const { open, closeCart, notice, setNotice, siteOrigin } = useCartUi();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    // showModal() throws if already open, close() on a closed dialog is a no-op
    // that still fires nothing — so both are guarded rather than called blindly.
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // cart_viewed once per opening (SHO-87), not on every cart update while open.
  const counted = useRef(false);
  useEffect(() => {
    if (!open) {
      counted.current = false;
      return;
    }
    if (counted.current || !cart) return;
    counted.current = true;
    analytics()?.capture(PRODUCT_EVENTS.cartViewed, cartViewedProperties(cart));
  }, [open, cart]);

  /*
   * Quantity changes and removals show at once (SHO-52). The optimistic layer
   * lasts until the action's re-render brings Shopify's cart in as `cart`; if
   * the action failed, that cart is the old one, so the change simply undoes
   * itself, and the message says why.
   */
  const [state, applyChange] = useOptimistic(
    initialOptimisticCart(cart),
    (current, change: CartChange) =>
      optimisticCartReducer(current, { type: "start", change }),
  );
  // Why the last change failed; the next change replaces it. `notice` is about
  // an earlier add, which no later change settles, so it stays until closing.
  const [error, setError] = useState<string | null>(null);
  // Counts closings, so a change that fails after the drawer closed doesn't
  // leave its error waiting for the next opening.
  const closings = useRef(0);
  const shown = optimisticCart(state);
  const busy = pendingLineIds(state);
  const lines = shown?.lines.nodes ?? [];

  const changeLine = async (formData: FormData) => {
    const lineId = String(formData.get("lineId") ?? "");
    const remove = formData.get("quantity") === null;
    const quantity = Number(formData.get("quantity") ?? 0);
    const startedAt = closings.current;
    const fail = (message: string) => {
      if (closings.current === startedAt) setError(message);
    };
    setError(null);
    applyChange(
      remove || quantity <= 0
        ? { id: crypto.randomUUID(), kind: "remove", lineId }
        : { id: crypto.randomUUID(), kind: "update", lineId, quantity },
    );
    try {
      const result = await (remove ? removeCartLine(formData) : updateCartLine(formData));
      if (result.message) fail(result.message);
    } catch {
      // The request itself failed (offline, a deploy mid-flight). The change
      // undoes itself when this returns; say so rather than reach the error page.
      fail("Your cart couldn't be updated. Check your connection and try again.");
    }
  };

  const invalidGift = lines.some(
    (line) =>
      isNestedLine(line) &&
      (line.quantity < 1 || Number(line.cost.totalAmount.amount) !== 0),
  );

  return (
    /*
     * The backdrop click below is a mouse convenience with no keyboard
     * equivalent to add: keyboard users already close a modal <dialog> with
     * Escape (native) or the Close button. jsx-a11y can't see that the element
     * is a dialog handling its own keyboard dismissal, so the two rules are
     * disabled for this element only.
     */
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label="Shopping cart"
      className="cart-drawer"
      // Escape and any native close route through here, so context state can
      // never drift out of step with the element's real open/closed state. The
      // drawer stays mounted, so an old error would still be there on reopening.
      onClose={() => {
        closings.current += 1;
        setError(null);
        closeCart();
      }}
      // The dialog element fills the viewport; its visible panel is the inner
      // div. A click landing on the element itself is therefore a click on the
      // backdrop.
      onClick={(event) => {
        if (event.target === ref.current) closeCart();
      }}
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-border px-4 py-4">
          <h2 id={CART_DRAWER_TITLE_ID} className="text-lg font-semibold">
            Cart{/* A real space: the margin alone reads "Cart2 items". */}{" "}
            {shown?.totalQuantity ? (
              <span className="ml-2 text-sm font-normal text-foreground-muted">
                {shown.totalQuantity} {shown.totalQuantity === 1 ? "item" : "items"}
              </span>
            ) : null}
          </h2>
          <button
            type="button"
            onClick={closeCart}
            className="rounded-md px-2 py-1 text-sm text-foreground-muted hover:text-foreground"
          >
            Close
            <span className="sr-only"> cart</span>
          </button>
        </header>

        {/* Above the lines, so it is read before the list rather than after it. */}
        <FreeShippingBar
          subtotal={lines.length > 0 ? (shown?.cost.subtotalAmount ?? null) : null}
          open={open}
        />

        <DrawerAlert message={notice} />
        <DrawerAlert message={error} />

        {lines.length === 0 ? (
          <p className="flex-1 px-4 py-8 text-sm text-foreground-muted">
            Your cart is empty.
          </p>
        ) : (
          // One scrolling region for lines and suggestions, so suggestions sit
          // under the last line rather than pushing the checkout off screen.
          <div className="flex-1 overflow-y-auto">
            <ul className="divide-y divide-border">
              {lines.map((line) => {
                // `merchandise` is a union in the schema, but ProductVariant is
                // its only member we select, so codegen flattens it — no
                // __typename narrowing needed here.
                const variant = line.merchandise;

                if (isNestedLine(line)) {
                  const unavailable =
                    line.quantity < 1 || Number(line.cost.totalAmount.amount) !== 0;
                  return (
                    <li
                      key={line.id}
                      className="flex items-center gap-3 py-2 pl-[5.75rem] pr-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-brand-600">
                          {unavailable ? "Gift unavailable" : "Free gift"}
                        </p>
                        <p className="truncate text-sm">{variant.product.title}</p>
                      </div>
                      <p className="font-mono text-sm">
                        {formatMoney(line.cost.totalAmount)}
                      </p>
                      {unavailable ? (
                        <form action={changeLine}>
                          <input type="hidden" name="lineId" value={line.id} />
                          <button className="underline" type="submit">
                            Remove
                            <span className="sr-only"> {variant.product.title}</span>
                          </button>
                        </form>
                      ) : null}
                    </li>
                  );
                }

                return (
                  <li
                    key={line.id}
                    aria-busy={busy.has(line.id)}
                    className={`flex gap-3 px-4 py-4 ${busy.has(line.id) ? "opacity-60" : ""}`}
                  >
                    {variant.image ? (
                      // Plain <img>: these are Shopify CDN URLs at a fixed small
                      // size inside a dialog, so next/image's optimisation and
                      // layout machinery would cost more than it returns.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={variant.image.url}
                        alt=""
                        width={64}
                        height={64}
                        className="h-16 w-16 shrink-0 rounded-md border border-border object-cover"
                      />
                    ) : null}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {variant.product.title}
                      </p>
                      {variant.title !== "Default Title" ? (
                        <p className="text-xs text-foreground-muted">{variant.title}</p>
                      ) : null}

                      {/*
                      The subscription line is the whole reason the selling-plan
                      filter exists. Showing it here is how a shopper confirms
                      they bought a subscription rather than a one-off.
                    */}
                      {line.sellingPlanAllocation ? (
                        <p className="mt-0.5 text-xs font-medium text-brand-600">
                          {planDisplayName(line.sellingPlanAllocation.sellingPlan)}
                        </p>
                      ) : null}

                      <div className="mt-2 flex items-center justify-between gap-2">
                        {supplyUnits(
                          line.sellingPlanAllocation?.sellingPlan.options,
                          packSize(variant.selectedOptions),
                        ) > 1 &&
                        line.quantity ===
                          supplyUnits(
                            line.sellingPlanAllocation?.sellingPlan.options,
                            packSize(variant.selectedOptions),
                          ) ? (
                          // A 60- or 90-day plan's quantity is its supply, set by
                          // the plan (deliveryQuote), so it can only be removed.
                          // Any other quantity (the same plan added twice) keeps
                          // the quantity box, so it can be corrected.
                          <p className="text-xs text-foreground-muted">
                            {supplyLabel(
                              supplyUnits(
                                line.sellingPlanAllocation?.sellingPlan.options,
                                packSize(variant.selectedOptions),
                              ),
                              packSize(variant.selectedOptions),
                            )}
                          </p>
                        ) : (
                          <form action={changeLine} className="flex items-center gap-1">
                            <input type="hidden" name="lineId" value={line.id} />
                            <label htmlFor={`qty-${line.id}`} className="sr-only">
                              Quantity for {variant.product.title}
                            </label>
                            <QuantityInput
                              id={`qty-${line.id}`}
                              quantity={line.quantity}
                            />
                            <button
                              type="submit"
                              className="rounded-md px-2 py-1 text-xs text-brand-600 underline underline-offset-2"
                            >
                              Update
                            </button>
                          </form>
                        )}

                        <p className="font-mono text-sm">
                          {formatMoney(line.cost.totalAmount)}
                        </p>
                      </div>
                    </div>

                    <form action={changeLine}>
                      <input type="hidden" name="lineId" value={line.id} />
                      <button
                        type="submit"
                        className="text-xs text-foreground-muted underline underline-offset-2 hover:text-danger"
                      >
                        Remove
                        <span className="sr-only">
                          {" "}
                          {variant.product.title} from cart
                        </span>
                      </button>
                    </form>
                  </li>
                );
              })}
            </ul>
            <Suspense fallback={null}>
              <SuggestionsWhenReady
                onAdd={() => {
                  const startedAt = closings.current;
                  return (message, giftMissing) => {
                    if (giftMissing) setNotice(message);
                    if (closings.current === startedAt)
                      setError(giftMissing ? null : message);
                  };
                }}
                suggestions={suggestions}
              />
            </Suspense>
          </div>
        )}

        {cart && shown && lines.length > 0 ? (
          <footer className="border-t border-border px-4 py-4">
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="text-foreground-muted">Subtotal</span>
              <span className="font-mono font-medium">
                {formatMoney(shown.cost.subtotalAmount)}
              </span>
            </div>

            <p className="mb-3 text-xs text-foreground-muted">
              Taxes and shipping calculated at checkout.
            </p>

            {cartRenewalTerms(lines) ? (
              <p className="mb-3 text-xs text-foreground-muted">
                {cartRenewalTerms(lines)}
              </p>
            ) : null}

            {/*
              The handoff rechecks the saved cart before redirecting to Shopify. A real
              anchor keeps middle-click, right-click and keyboard behaviour that
              a scripted redirect would break.
            */}
            {/*
              Held while a line change is in flight: Shopify's checkout would
              open on the cart before the change, and a failure couldn't be
              shown once the shopper had left. Express checkout waits too: it
              opens the same cart.
            */}
            {invalidGift ? (
              <p role="alert">Remove the unavailable gift before checking out.</p>
            ) : busy.size > 0 ? (
              <p
                aria-live="polite"
                className="block rounded-md bg-brand-600 px-4 py-3 text-center text-sm font-semibold text-surface opacity-60"
              >
                Updating your cart…
              </p>
            ) : (
              <CheckoutLinks reference={reference} cart={cart} siteOrigin={siteOrigin} />
            )}
          </footer>
        ) : null}
      </div>
    </dialog>
  );
};
