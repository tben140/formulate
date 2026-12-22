"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/**
 * Whether the cart drawer is open.
 *
 * This, and the drawer's message, is the only cart state on the client. The cart
 * *contents* are server state, fetched in the root layout and passed down as
 * props — so there is no client-side cache to keep in step, and no moment where
 * the drawer and the header count can disagree.
 */

interface CartUiValue {
  readonly open: boolean;
  /** `notice` is what the shopper must know about the add that opened it. */
  readonly openCart: (notice?: string) => void;
  readonly closeCart: () => void;
  /**
   * The message in the drawer's alert. It lives here because the drawer is
   * modal: anything the page says while it is open can't be seen or heard.
   */
  readonly notice: string | null;
  readonly setNotice: (notice: string | null) => void;
  /**
   * This site's origin (`siteUrl.origin`, lib/site.ts), threaded down from the
   * server so Klaviyo payloads carry product URLs on the public site: a flow
   * email links to whatever is in `URL`. A preview deployment resolves to
   * production's origin, which is the right place for an email to point.
   */
  readonly siteOrigin: string;
}

const CartUiContext = createContext<CartUiValue | null>(null);

export const CartProvider = ({
  children,
  siteOrigin,
}: {
  children: ReactNode;
  siteOrigin: string;
}) => {
  const [open, setOpen] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);

  const openCart = useCallback((message?: string) => {
    setNotice(message ?? null);
    setOpen(true);
  }, []);
  const closeCart = useCallback(() => {
    setOpen(false);
    setNotice(null);
  }, []);

  const value = useMemo(
    () => ({ open, openCart, closeCart, notice, setNotice, siteOrigin }),
    [open, openCart, closeCart, notice, siteOrigin],
  );

  return <CartUiContext value={value}>{children}</CartUiContext>;
};

export const useCartUi = (): CartUiValue => {
  const value = useContext(CartUiContext);
  if (!value) {
    throw new Error("useCartUi must be used inside <CartProvider>.");
  }
  return value;
};

/**
 * The cart drawer's heading. A suggestion add hands focus to it, because the
 * button that had focus leaves the list (see cart-suggestions.tsx).
 */
export const CART_DRAWER_TITLE_ID = "cart-drawer-title";
