"use client";

import { numericId } from "@formulate/analytics";
import dynamic from "next/dynamic";
import type { ComponentProps } from "react";

/**
 * Hydrogen's Shop Pay button, in its own file and its own download. The cart
 * drawer is on every page, so importing it directly put Hydrogen's code in
 * every page's first load.
 *
 * If that download fails there's no button, and nothing else changes: Shop Pay
 * is a shortcut, and the error would otherwise replace the page, with Add to
 * cart and Checkout on it.
 */
export const ShopPayButton = dynamic(
  () =>
    import("@shopify/hydrogen/react").then(
      (module) => module.ShopPayButton,
      () => () => null,
    ),
  { ssr: false },
);

interface Variant {
  readonly id: string;
  readonly quantity: number;
}

/**
 * The button for a product page, and without JavaScript a plain link to the
 * same checkout: the cart permalink this site serves (app/cart/[lines]). The
 * cart's button needs none, since the drawer only opens with JavaScript.
 */
export const ShopPayProductButton = ({
  variants,
  buys,
  ...props
}: Omit<ComponentProps<typeof ShopPayButton>, "variants" | "checkoutUrl"> & {
  readonly variants: Variant[];
  /** Named on the plain link, which always buys this one. */
  readonly buys?: string;
}) => (
  <>
    <ShopPayButton {...props} variants={variants} />
    <noscript>
      <a
        href={`/cart/${variants
          .map(({ id, quantity }) => `${numericId(id)}:${quantity}`)
          .join(",")}?payment=shop_pay`}
        className="block rounded-lg border border-border px-4 py-3 text-center text-sm font-semibold"
      >
        {buys ? `Buy ${buys} with Shop Pay` : "Buy with Shop Pay"}
      </a>
    </noscript>
  </>
);
