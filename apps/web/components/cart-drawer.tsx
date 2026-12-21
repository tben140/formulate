"use client";

import { EVENTS, startedCheckout } from "@formulate/analytics";
import {
  FREE_SHIPPING_THRESHOLD,
  formatMoney,
  freeShippingProgress,
  type Cart,
} from "@formulate/shopify";
import { useEffect, useRef } from "react";

import { removeCartLine, updateCartLine } from "@/app/actions/cart";
import { track } from "@/lib/klaviyo";

import { useCartUi } from "./cart-provider";
import { FreeShippingBar } from "./free-shipping-bar";
import { JewelBadge } from "./jewel-badge";

const UK_STANDARD_DELIVERY_GBP = 3.95;

/**
 * The slide-in cart.
 *
 * Built on the native `<dialog>` element so focus trapping, Escape dismissal,
 * page inerting and `::backdrop` come from the browser. Only the slide
 * animation is ours (in globals.css).
 *
 * Line items use tactile `- / qty / +` steppers backed by Server Actions,
 * 4:3 bordered thumbnails, emerald subscription indicators, and upfront UK
 * delivery transparency (no drip pricing at checkout).
 */
export const CartDrawer = ({ cart }: { readonly cart: Cart | null }) => {
  const { open, closeCart, storeDomain } = useCartUi();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    // showModal() throws if already open, close() on a closed dialog is a no-op
    // that still fires nothing — so both are guarded rather than called blindly.
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const lines = cart?.lines.nodes ?? [];
  const subtotal = lines.length > 0 ? (cart?.cost.subtotalAmount ?? null) : null;
  const shippingProgress = subtotal ? freeShippingProgress(subtotal) : null;
  const isGbp = subtotal?.currencyCode === FREE_SHIPPING_THRESHOLD.currencyCode;
  const freeDelivery = shippingProgress?.kind === "unlocked";
  const deliveryCost = isGbp && !freeDelivery ? UK_STANDARD_DELIVERY_GBP : 0;
  const estimatedTotal =
    subtotal && isGbp
      ? {
          amount: (Number.parseFloat(subtotal.amount) + deliveryCost).toFixed(2),
          currencyCode: subtotal.currencyCode,
        }
      : subtotal;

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
      // never drift out of step with the element's real open/closed state.
      onClose={closeCart}
      // The dialog element fills the viewport; its visible panel is the inner
      // div. A click landing on the element itself is therefore a click on the
      // backdrop.
      onClick={(event) => {
        if (event.target === ref.current) closeCart();
      }}
    >
      <div className="flex h-full flex-col bg-page text-foreground">
        <header className="flex items-center justify-between border-b border-border bg-surface px-4 py-3.5">
          <h2 className="text-base font-semibold">
            Your cart
            {cart?.totalQuantity ? (
              <span className="ml-2 font-mono text-xs font-normal text-foreground-muted">
                ({cart.totalQuantity})
              </span>
            ) : null}
          </h2>
          <button
            type="button"
            onClick={closeCart}
            className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border border-border bg-page px-2.5 text-xs font-medium text-foreground-muted transition-colors hover:border-border-strong hover:text-foreground"
          >
            Close
            <span className="sr-only"> cart</span>
          </button>
        </header>

        {/* Above the lines, so it is read before the list rather than after it. */}
        <FreeShippingBar subtotal={subtotal} />

        {lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <p className="text-sm font-medium text-foreground">Your cart is empty.</p>
            <p className="max-w-xs text-xs text-foreground-muted">
              Free UK tracked delivery unlocks automatically on orders over £40.
            </p>
            <button
              type="button"
              onClick={closeCart}
              className="mt-1 cursor-pointer rounded-lg border border-border-strong bg-surface px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:border-selection-border"
            >
              Continue shopping
            </button>
          </div>
        ) : (
          <ul className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
            {lines.map((line) => {
              // `merchandise` is a union in the schema, but ProductVariant is
              // its only member we select, so codegen flattens it.
              const variant = line.merchandise;
              const isNearSquare =
                typeof variant.image?.width === "number" &&
                typeof variant.image?.height === "number" &&
                variant.image.height > 0 &&
                variant.image.width / variant.image.height < 1.15;

              return (
                <li
                  key={line.id}
                  className="flex gap-3 rounded-xl border border-border bg-surface p-3"
                >
                  {variant.image ? (
                    // Plain <img>: Shopify CDN URLs at a fixed small size inside
                    // a dialog where next/image overhead returns nothing.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={variant.image.url}
                      alt=""
                      width={80}
                      height={60}
                      className={`h-[60px] w-20 shrink-0 self-start rounded-lg border border-border bg-surface-muted ${
                        isNearSquare ? "object-contain" : "object-cover"
                      }`}
                    />
                  ) : null}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {variant.product.title}
                      </p>
                      <p className="shrink-0 font-mono text-sm font-semibold text-foreground">
                        {formatMoney(line.cost.totalAmount)}
                      </p>
                    </div>

                    {variant.title !== "Default Title" ? (
                      <p className="mt-0.5 font-mono text-xs text-foreground-muted">
                        {variant.title}
                      </p>
                    ) : null}

                    {/*
                      Confirms when a line was added as a subscription rather
                      than a one-off, matching the selling-plan filter contract.
                    */}
                    {line.sellingPlanAllocation ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <JewelBadge material="emerald">Subscribe</JewelBadge>
                        <span className="text-xs text-success">
                          {line.sellingPlanAllocation.sellingPlan.name}
                        </span>
                      </div>
                    ) : null}

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <div
                        className="inline-flex items-center overflow-hidden rounded-lg border border-border-strong bg-page"
                        aria-label={`Quantity controls for ${variant.product.title}`}
                      >
                        <form action={updateCartLine}>
                          <input type="hidden" name="lineId" value={line.id} />
                          <input
                            type="hidden"
                            name="quantity"
                            value={Math.max(0, line.quantity - 1)}
                          />
                          <button
                            type="submit"
                            aria-label={`Decrease quantity of ${variant.product.title}`}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center font-mono text-sm text-foreground transition-colors hover:bg-surface-muted"
                          >
                            −
                          </button>
                        </form>
                        <span
                          aria-live="polite"
                          className="inline-flex h-8 min-w-8 items-center justify-center border-x border-border px-2 font-mono text-xs font-semibold text-foreground"
                        >
                          {line.quantity}
                        </span>
                        <form action={updateCartLine}>
                          <input type="hidden" name="lineId" value={line.id} />
                          <input
                            type="hidden"
                            name="quantity"
                            value={line.quantity + 1}
                          />
                          <button
                            type="submit"
                            aria-label={`Increase quantity of ${variant.product.title}`}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center font-mono text-sm text-foreground transition-colors hover:bg-surface-muted"
                          >
                            +
                          </button>
                        </form>
                      </div>

                      <form action={removeCartLine}>
                        <input type="hidden" name="lineId" value={line.id} />
                        <button
                          type="submit"
                          className="cursor-pointer py-1 text-xs text-foreground-muted underline underline-offset-2 transition-colors hover:text-danger"
                        >
                          Remove
                          <span className="sr-only">
                            {" "}
                            {variant.product.title} from cart
                          </span>
                        </button>
                      </form>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {cart && lines.length > 0 && estimatedTotal ? (
          <footer className="border-t border-border bg-surface px-4 py-4">
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-foreground-muted">
                <span>Subtotal</span>
                <span className="font-mono text-foreground">
                  {formatMoney(cart.cost.subtotalAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between text-foreground-muted">
                <span>UK tracked delivery</span>
                <span
                  className={`font-mono ${freeDelivery ? "font-semibold text-success" : "text-foreground"}`}
                >
                  {isGbp
                    ? freeDelivery
                      ? "Free"
                      : formatMoney({
                          amount: UK_STANDARD_DELIVERY_GBP.toFixed(2),
                          currencyCode: "GBP",
                        })
                    : "At checkout"}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2 text-sm font-semibold text-foreground">
                <span>Estimated total (incl. VAT)</span>
                <span className="font-mono">{formatMoney(estimatedTotal)}</span>
              </div>
            </div>

            {/*
              A link, not a button with an onClick. Checkout is a cross-origin
              navigation to Shopify — a real anchor keeps middle-click,
              right-click and keyboard behaviour intact.
            */}
            <a
              href={cart.checkoutUrl}
              onClick={() =>
                track(EVENTS.startedCheckout, startedCheckout(cart, storeDomain))
              }
              className="dh-vermilion-cta mt-3.5 text-center no-underline"
            >
              <span>Checkout · {formatMoney(estimatedTotal)} →</span>
            </a>

            <p className="mt-2.5 text-center font-mono text-[11px] text-foreground-muted">
              30-day returns · UK batch tested · Order before 4pm
            </p>
          </footer>
        ) : null}
      </div>
    </dialog>
  );
};
