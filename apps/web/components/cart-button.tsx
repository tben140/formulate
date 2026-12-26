"use client";

import type { ReactNode } from "react";

import { CART_BUTTON_ID, useCartUi } from "./cart-provider";

/**
 * The header trigger. The count is its child, so it can stream in without
 * replacing the button: a shopper already on it keeps focus.
 *
 * The visible label is "Cart 2", which a screen reader would read as "Cart
 * two", so it hears "Open cart, 2 items" instead.
 */
export const CartButton = ({ children }: { readonly children: ReactNode }) => {
  const { openCart } = useCartUi();

  return (
    <button
      id={CART_BUTTON_ID}
      type="button"
      onClick={openCart}
      className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface-muted"
    >
      <span aria-hidden="true">Cart</span>
      <span className="sr-only">Open cart,</span> {children}
    </button>
  );
};

/** How many items, or that it isn't known yet (null), which isn't "empty". */
export const CartCount = ({ quantity }: { readonly quantity: number | null }) => {
  if (quantity === null) return <span className="sr-only">loading</span>;
  if (quantity === 0) return <span className="sr-only">empty</span>;
  return (
    <>
      <span className="sr-only">
        {quantity} {quantity === 1 ? "item" : "items"}
      </span>
      <span
        aria-hidden="true"
        className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-brand-600 px-1.5 text-xs font-semibold text-surface"
      >
        {quantity}
      </span>
    </>
  );
};
