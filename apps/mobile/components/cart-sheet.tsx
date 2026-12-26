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
  isNestedLine,
  packSize,
  planDisplayName,
  supplyLabel,
  supplyUnits,
  type Cart,
} from "@formulate/shopify";
import { useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";

import { ExpressCheckout, useCheckout } from "../lib/checkout";
import { trackEvent } from "../lib/klaviyo";
import { analytics } from "../lib/product-analytics";
import { SITE_ORIGIN } from "../lib/site";
import { useClearCart, useOptimisticCart, useUpdateCartLine } from "../lib/use-cart";

import { FreeShippingBar } from "./free-shipping-bar";
import { Text } from "./text";
import { ShopImage } from "./shop-image";

/**
 * What the add that opened the cart must tell the shopper: fewer went in than
 * asked, or the free gift didn't. iOS has no live regions, so it's announced
 * there, queued behind what VoiceOver says as the sheet opens.
 */
const CartNotice = ({ message }: { readonly message: string }) => {
  useEffect(() => {
    if (Platform.OS === "ios")
      AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  }, [message]);
  return (
    <Text
      accessibilityLiveRegion="polite"
      className="border-b border-border px-4 py-2 text-sm text-foreground"
    >
      {message}
    </Text>
  );
};

type CartLine = Cart["lines"]["nodes"][number];

/**
 * A free gift, under the product it came with (free-gift.ts). No controls:
 * Shopify removes it with its product. One with a price isn't free, so it says
 * so and can be taken off by itself, as on web.
 */
const GiftLine = ({
  line,
  onRemove,
}: {
  readonly line: CartLine;
  readonly onRemove: () => void;
}) => {
  const free = Number(line.cost.totalAmount.amount) === 0;
  const { title } = line.merchandise.product;
  const label = free ? "Free gift" : "Gift unavailable";
  const price = formatMoney(line.cost.totalAmount);
  return (
    <View className="flex-row items-center gap-3 border-b border-border py-2 pl-[5.75rem] pr-4">
      <View
        accessible
        accessibilityLabel={`${label}: ${title}, ${price}`}
        className="flex-1 flex-row items-center gap-3"
      >
        <View className="flex-1">
          <Text className="text-xs font-medium text-brand-600">{label}</Text>
          <Text numberOfLines={1} className="text-sm text-foreground">
            {title}
          </Text>
        </View>
        <Text className="text-sm text-foreground font-mono">{price}</Text>
      </View>
      {free ? null : (
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${title} from cart`}
          hitSlop={8}
        >
          <Text className="text-xs text-foreground-muted underline">Remove</Text>
        </Pressable>
      )}
    </View>
  );
};

/**
 * The cart, as a bottom sheet.
 *
 * A native `<Modal presentationStyle="pageSheet">` rather than a gesture
 * library. It is the real UIKit sheet — drag to dismiss, the rounded card
 * inset from the top, the correct behaviour when the keyboard appears — and it
 * needs no additional native module on top of Checkout Sheet Kit.
 *
 * Why a sheet rather than the side drawer web and the theme use: sliding in
 * from the right is a web idiom. On iOS the same *role* is filled by a sheet,
 * and copying the web's geometry would make the app read as a ported website.
 * Design parity is the design system, not the geometry — see
 * docs/adr/0005-parity-means-design-not-data.md.
 *
 * ⚠️ Shopify's checkout also presents as a sheet, so the two stack. That is
 * fine visually — ours is native and theirs is a full-bleed branded web
 * checkout — but it makes the dismissal rule below load-bearing.
 */
export const CartSheet = ({
  visible,
  notice = null,
  onClose,
}: {
  readonly visible: boolean;
  readonly notice?: string | null;
  readonly onClose: () => void;
}) => {
  // Line changes show at once; see useOptimisticCart (SHO-52).
  const { cart, busy, isPending } = useOptimisticCart();
  const updateLine = useUpdateCartLine();
  const clearCart = useClearCart();
  const checkout = useCheckout();

  /**
   * Whether the checkout that is closing completed, as opposed to being
   * abandoned. A ref rather than state: it is read inside an event listener
   * that must not re-subscribe, and nothing renders from it.
   */
  const purchased = useRef(false);
  /**
   * The cart that went to checkout. Only that one is cleared: an add still
   * running when it completes can have started a new cart by then.
   */
  const checkingOut = useRef<string>(undefined);

  // PostHog's cart_viewed (SHO-87), once per opening.
  const counted = useRef(false);
  useEffect(() => {
    if (!visible) {
      counted.current = false;
      return;
    }
    if (counted.current || !cart) return;
    counted.current = true;
    analytics()?.capture(PRODUCT_EVENTS.cartViewed, cartViewedProperties(cart));
  }, [visible, cart]);

  useEffect(() => {
    /*
     * Verified ordering from the SHO-56 spike, and again on order #1002:
     *
     *   completed  — carries the order id
     *   close      — later, when the buyer dismisses the confirmation
     *
     * ⚠️ The two events own DIFFERENT concerns, and conflating them produced a
     * real bug: dismissing this sheet inside `completed` left a blank white
     * screen the buyer could not escape.
     *
     * The cause is UIKit, not React. Shopify's checkout is presented OVER this
     * sheet, so dismissing this one while it still has a presented child tears
     * down the presenting controller and orphans the child.
     *
     *   completed -> clear the cart      (data; must be now, while we know)
     *   close     -> dismiss this sheet  (presentation; only once the checkout
     *                                     sheet has actually gone)
     *
     * Clearing still cannot move to `close`, for the original reason: `close`
     * fires on abandonment too, and clearing there would throw away a cart the
     * buyer never bought.
     */
    const completed = checkout.addEventListener("completed", () => {
      purchased.current = true;
      clearCart.mutate(checkingOut.current);
    });

    const closed = checkout.addEventListener("close", () => {
      // Only after a purchase. A buyer who backed out of checkout should find
      // their cart exactly where they left it, not dismissed from under them.
      if (!purchased.current) return;
      purchased.current = false;
      onClose();
    });

    const errored = checkout.addEventListener("error", () => {
      // The cart is deliberately left intact, and this sheet stays open. A
      // failed checkout is not a completed one, and discarding what the buyer
      // assembled is the worst possible response to a payment problem.
      purchased.current = false;
    });

    return () => {
      completed?.remove();
      closed?.remove();
      errored?.remove();
    };
    // `clearCart` and `checkout` are stable for the life of the component;
    // including them would re-subscribe on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const lines = cart?.lines.nodes ?? [];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      // Swipe-to-dismiss and the hardware back button both route here, so
      // React state can never drift from what is actually on screen.
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-surface">
        <View className="flex-row items-center justify-between border-b border-border px-4 py-4">
          <Text className="text-lg font-semibold text-foreground">
            Cart
            {cart?.totalQuantity ? (
              <Text className="text-sm font-normal text-foreground-muted">
                {"  "}
                {cart.totalQuantity} {cart.totalQuantity === 1 ? "item" : "items"}
              </Text>
            ) : null}
          </Text>

          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close cart"
            hitSlop={8}
          >
            <Text className="text-sm text-foreground-muted">Close</Text>
          </Pressable>
        </View>

        {/* Above the lines, so VoiceOver reaches it before the list. */}
        <FreeShippingBar
          subtotal={lines.length > 0 ? (cart?.cost.subtotalAmount ?? null) : null}
        />

        {notice ? <CartNotice message={notice} /> : null}

        {updateLine.lineError ? (
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            className="border-b border-border px-4 py-2 text-sm text-danger"
          >
            {updateLine.lineError.message}
          </Text>
        ) : null}

        {isPending ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator accessible accessibilityLabel="Loading your cart" />
          </View>
        ) : lines.length === 0 ? (
          <Text className="p-8 text-sm text-foreground-muted">Your cart is empty.</Text>
        ) : (
          <ScrollView contentContainerClassName="pb-4" style={{ minHeight: 128 }}>
            {lines.map((line) => {
              const variant = line.merchandise;

              if (isNestedLine(line)) {
                return (
                  <GiftLine
                    key={line.id}
                    line={line}
                    onRemove={() => updateLine.mutate({ lineId: line.id, quantity: 0 })}
                  />
                );
              }

              return (
                <View
                  key={line.id}
                  accessibilityState={{ busy: busy.has(line.id) }}
                  className={`flex-row gap-3 border-b border-border px-4 py-4 ${busy.has(line.id) ? "opacity-60" : ""}`}
                >
                  {variant.image ? (
                    <ShopImage
                      url={variant.image.url}
                      width={64}
                      height={64}
                      transition={0}
                      style={{ width: 64, height: 64, borderRadius: 8 }}
                    />
                  ) : null}

                  <View className="flex-1">
                    <Text className="text-sm font-medium text-foreground">
                      {variant.product.title}
                    </Text>

                    {variant.title !== "Default Title" ? (
                      <Text className="text-xs text-foreground-muted">
                        {variant.title}
                      </Text>
                    ) : null}

                    {/*
                      The subscription line. This is how a buyer confirms they
                      bought a subscription rather than a one-off, and the whole
                      reason the selling-plan filter exists.
                    */}
                    {line.sellingPlanAllocation ? (
                      <Text className="mt-0.5 text-xs font-medium text-brand-600">
                        {planDisplayName(line.sellingPlanAllocation.sellingPlan)}
                      </Text>
                    ) : null}

                    <View className="mt-2 flex-row items-center justify-between">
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
                        // the stepper, so it can be corrected.
                        <View className="flex-1 flex-row items-center gap-3 pr-3">
                          <Text className="shrink text-xs text-foreground-muted">
                            {supplyLabel(
                              supplyUnits(
                                line.sellingPlanAllocation?.sellingPlan.options,
                                packSize(variant.selectedOptions),
                              ),
                              packSize(variant.selectedOptions),
                            )}
                          </Text>
                          <Pressable
                            onPress={() =>
                              updateLine.mutate({ lineId: line.id, quantity: 0 })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${variant.product.title} from cart`}
                            hitSlop={8}
                          >
                            <Text className="text-xs text-foreground-muted underline">
                              Remove
                            </Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View className="flex-row items-center gap-3">
                          <Pressable
                            onPress={() =>
                              updateLine.mutate({
                                lineId: line.id,
                                quantity: line.quantity - 1,
                              })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Decrease quantity of ${variant.product.title}`}
                            hitSlop={8}
                            className="h-8 w-8 items-center justify-center rounded-md border border-border"
                          >
                            <Text className="text-foreground">−</Text>
                          </Pressable>

                          <Text
                            className="min-w-6 text-center text-sm text-foreground"
                            accessibilityLabel={`Quantity ${line.quantity}`}
                          >
                            {line.quantity}
                          </Text>

                          <Pressable
                            onPress={() =>
                              updateLine.mutate({
                                lineId: line.id,
                                quantity: line.quantity + 1,
                              })
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`Increase quantity of ${variant.product.title}`}
                            hitSlop={8}
                            className="h-8 w-8 items-center justify-center rounded-md border border-border"
                          >
                            <Text className="text-foreground">+</Text>
                          </Pressable>
                        </View>
                      )}

                      <Text className="text-sm text-foreground font-mono">
                        {formatMoney(line.cost.totalAmount)}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}

        {cart && lines.length > 0 ? (
          // Scrolls past this height, so long renewal terms in large text can't push
          // Checkout off the screen or the lines out of reach.
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 0, maxHeight: "60%" }}
            className="border-t border-border"
            contentContainerClassName="px-4 pb-8 pt-4"
          >
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="text-sm text-foreground-muted">Subtotal</Text>
              <Text className="text-sm font-medium text-foreground font-mono">
                {formatMoney(cart.cost.subtotalAmount)}
              </Text>
            </View>

            <Text className="mb-3 text-xs text-foreground-muted">
              Taxes and shipping calculated at checkout.
            </Text>

            {cartRenewalTerms(lines) ? (
              // Above every way to pay: express checkout can skip Shopify's
              // checkout page, where the terms would otherwise be shown.
              <Text className="mb-3 text-xs text-foreground-muted">
                {cartRenewalTerms(lines)}
              </Text>
            ) : null}

            {/* Held while a line change is in flight, as on web. */}
            <Pressable
              onPress={() => {
                analytics()?.capture(
                  PRODUCT_EVENTS.checkoutStarted,
                  checkoutStartedProperties(cart),
                );
                // Klaviyo's Started Checkout (SHO-109), as web sends it.
                trackEvent(EVENTS.startedCheckout, startedCheckout(cart, SITE_ORIGIN));
                checkingOut.current = cart.id;
                checkout.present(cart.checkoutUrl);
              }}
              disabled={busy.size > 0}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy.size > 0, busy: busy.size > 0 }}
              className={`rounded-md bg-brand-600 px-4 py-3 ${busy.size > 0 ? "opacity-60" : ""}`}
            >
              <Text className="text-center text-sm font-semibold text-surface">
                {busy.size > 0 ? "Updating your cart…" : "Checkout"}
              </Text>
            </Pressable>

            {/* A wallet purchase completes here, so the cart is cleared as
                after checkout; the sheet stays, now showing it empty. */}
            {/* Waits while a line change is in flight, as Checkout does. */}
            {busy.size > 0 ? null : (
              <ExpressCheckout
                cartId={cart.id}
                onComplete={() => clearCart.mutate(cart.id)}
              />
            )}
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
};
