import { formatMoney, freeShippingProgress } from "@formulate/shopify";
import { useShopifyCheckoutSheet } from "@shopify/checkout-sheet-kit";
import { Image } from "expo-image";
import { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";

import { useCart, useClearCart, useUpdateCartLine } from "../lib/use-cart";

import { FreeShippingBar } from "./free-shipping-bar";

/** Standard UK tracked shipping fee applied below the £40 free-delivery bar. */
const UK_STANDARD_SHIPPING_GBP = 3.95;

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
  onClose,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
}) => {
  const { data: cart, isPending } = useCart();
  const updateLine = useUpdateCartLine();
  const clearCart = useClearCart();
  const checkout = useShopifyCheckoutSheet();

  /**
   * Whether the checkout that is closing completed, as opposed to being
   * abandoned. A ref rather than state: it is read inside an event listener
   * that must not re-subscribe, and nothing renders from it.
   */
  const purchased = useRef(false);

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
      clearCart.mutate();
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
  const subtotal = cart?.cost.subtotalAmount ?? null;
  const shippingProgress = subtotal ? freeShippingProgress(subtotal) : null;
  const isGbp = subtotal?.currencyCode === "GBP";
  const shippingUnlocked = shippingProgress?.kind === "unlocked";
  const estimatedTotal =
    subtotal && isGbp
      ? {
          amount: (
            Number(subtotal.amount) + (shippingUnlocked ? 0 : UK_STANDARD_SHIPPING_GBP)
          ).toFixed(2),
          currencyCode: subtotal.currencyCode,
        }
      : subtotal;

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
            className="min-h-10 justify-center rounded-md px-2"
          >
            <Text className="text-sm font-medium text-foreground-muted">Close</Text>
          </Pressable>
        </View>

        {/* Above the lines, so VoiceOver reaches it before the list. */}
        <FreeShippingBar subtotal={lines.length > 0 ? subtotal : null} />

        {isPending ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator />
          </View>
        ) : lines.length === 0 ? (
          <View className="flex-1 items-center justify-center px-6 text-center">
            <Text className="text-base font-medium text-foreground">
              Your cart is empty.
            </Text>
            <Text className="mt-1.5 text-center text-sm text-foreground-muted">
              Free UK tracked delivery unlocks automatically at £40.
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              className="mt-5 min-h-11 justify-center rounded-lg border border-selection-border bg-selection-surface px-5 py-2.5"
            >
              <Text className="text-sm font-semibold text-foreground">
                Continue shopping
              </Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView contentContainerClassName="pb-4">
            {lines.map((line) => {
              const variant = line.merchandise;

              return (
                <View
                  key={line.id}
                  className="flex-row gap-3 border-b border-border px-4 py-4"
                >
                  {variant.image ? (
                    <View className="self-start overflow-hidden rounded-lg border border-border bg-surface-muted p-1">
                      <Image
                        source={variant.image.url}
                        contentFit="contain"
                        style={{ width: 72, height: 54, borderRadius: 4 }}
                        accessibilityIgnoresInvertColors
                      />
                    </View>
                  ) : null}

                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-foreground">
                      {variant.product.title}
                    </Text>

                    {variant.title !== "Default Title" ? (
                      <Text className="mt-0.5 text-xs text-foreground-muted">
                        {variant.title}
                      </Text>
                    ) : null}

                    {/*
                      The subscription line. This is how a buyer confirms they
                      bought a subscription rather than a one-off, and the whole
                      reason the selling-plan filter exists.
                    */}
                    {line.sellingPlanAllocation ? (
                      <View className="mt-1.5 self-start rounded bg-badge-emerald-surface px-2 py-0.5">
                        <Text className="text-[11px] font-semibold text-badge-emerald-foreground">
                          {line.sellingPlanAllocation.sellingPlan.name}
                        </Text>
                      </View>
                    ) : null}

                    <View className="mt-3 flex-row items-center justify-between">
                      <View className="flex-row items-center rounded-lg border border-border bg-page">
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
                          className="h-9 w-9 items-center justify-center"
                        >
                          <Text className="text-base font-medium text-foreground">−</Text>
                        </Pressable>

                        <Text
                          className="min-w-7 text-center text-sm font-medium text-foreground"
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
                          className="h-9 w-9 items-center justify-center"
                        >
                          <Text className="text-base font-medium text-foreground">+</Text>
                        </Pressable>
                      </View>

                      <Text className="text-sm font-semibold text-foreground">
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
          <View className="border-t border-border bg-page px-4 pb-8 pt-4">
            <View className="mb-1.5 flex-row items-center justify-between">
              <Text className="text-xs text-foreground-muted">UK tracked delivery</Text>
              <Text
                className={`text-xs font-semibold ${
                  shippingUnlocked ? "text-success" : "text-foreground"
                }`}
              >
                {shippingUnlocked
                  ? "Free"
                  : isGbp
                    ? formatMoney({
                        amount: UK_STANDARD_SHIPPING_GBP.toFixed(2),
                        currencyCode: "GBP",
                      })
                    : "Calculated at checkout"}
              </Text>
            </View>

            <View className="mb-3 flex-row items-center justify-between">
              <Text className="text-sm font-medium text-foreground">
                Estimated total (incl. VAT)
              </Text>
              <Text className="text-base font-semibold text-foreground">
                {estimatedTotal ? formatMoney(estimatedTotal) : ""}
              </Text>
            </View>

            <Pressable
              onPress={() => checkout.present(cart.checkoutUrl)}
              accessibilityRole="button"
              className="min-h-14 items-center justify-center rounded-lg border border-action-crest bg-action-mid px-4 py-3.5 active:opacity-90"
            >
              <Text className="text-center text-sm font-semibold text-action-foreground">
                {estimatedTotal
                  ? `Checkout · ${formatMoney(estimatedTotal)}`
                  : "Checkout"}
              </Text>
            </Pressable>

            <Text className="mt-3 text-center text-xs text-foreground-muted">
              30-day returns · UK batch tested · Order before 4pm
            </Text>
          </View>
        ) : null}
      </View>
    </Modal>
  );
};
