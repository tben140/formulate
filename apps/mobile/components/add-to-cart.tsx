import {
  defaultSelectedOptions,
  findVariantByOptions,
  formatMoney,
  purchasableAllocations,
  withOption,
  type ProductByHandleResult,
  type SelectedOption,
} from "@formulate/shopify";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, Pressable, Text, View } from "react-native";

import { useAddToCart } from "../lib/use-cart";

import { FreeShippingBar } from "./free-shipping-bar";

type Product = NonNullable<ProductByHandleResult["product"]>;

/** Sentinel for "buy it once". Not a plan id, so it is never sent. */
const ONE_TIME = "";

/**
 * Extracts a day count from supply option labels like "30-day supply" or
 * "90 days" so we can display a per-day price cue alongside the pack price.
 */
const parseSupplyDays = (label: string): number | null => {
  const match = /\b(\d+)\s*-?\s*day/i.exec(label);
  if (!match?.[1]) return null;
  const days = Number(match[1]);
  return Number.isFinite(days) && days > 0 ? days : null;
};

const formatCadenceShort = (planName: string): string => {
  const days = parseSupplyDays(planName);
  if (days) return `Every ${days} days`;
  return planName.replace(/^deliver\s+/i, "");
};

/**
 * Variant pickers, UK DMCCA-compliant subscribe-and-save, and add to cart.
 *
 * The selection rules come from `packages/shopify` and are the same ones
 * apps/web renders — `findVariantByOptions`, `withOption`,
 * `purchasableAllocations`. Only the rendering differs, which is the whole
 * point of keeping them as pure functions over plain data.
 */
export const AddToCart = ({
  product,
  onAdded,
}: {
  readonly product: Product;
  readonly onAdded: () => void;
}) => {
  const addToCart = useAddToCart();

  const [selected, setSelected] = useState<readonly SelectedOption[]>(() =>
    defaultSelectedOptions(product.variants.nodes),
  );
  // UK DMCCA compliance: one-time purchase is always the default; recurring
  // subscriptions must be an explicit opt-in.
  const [planId, setPlanId] = useState<string>(ONE_TIME);

  const variant = findVariantByOptions(product.variants.nodes, selected);

  /*
   * ⚠️ Only plans whose group is owned by an installed app.
   *
   * This store's ski wax allocates three plans to its variant and two of them
   * are Shopify seed data that nothing manages. They add to the cart and
   * complete at checkout, then never charge or ship again.
   */
  const allocations = variant
    ? purchasableAllocations(
        product.sellingPlanGroups.nodes,
        variant.sellingPlanAllocations.nodes,
      )
    : [];

  // Derived rather than reset in an effect, so moving to a variant that does
  // not offer the plan falls back to one-time without destroying the choice —
  // moving back restores it.
  const effectivePlanId = allocations.some((a) => a.sellingPlan.id === planId)
    ? planId
    : ONE_TIME;

  const isSubscribed = effectivePlanId !== ONE_TIME;
  const chosenAllocation = allocations.find((a) => a.sellingPlan.id === effectivePlanId);
  const firstAllocation = allocations[0] ?? null;
  const displayPrice =
    chosenAllocation?.priceAdjustments[0]?.price ?? variant?.price ?? null;
  const subPreviewPrice =
    chosenAllocation?.priceAdjustments[0]?.price ??
    firstAllocation?.priceAdjustments[0]?.price ??
    null;

  const soldOut = Boolean(variant && !variant.availableForSale);
  const disabled = !variant || soldOut || addToCart.isPending;

  useEffect(() => {
    if (addToCart.isError && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(addToCart.error.message);
    }
  }, [addToCart.isError, addToCart.error]);

  const ctaLabel = addToCart.isPending
    ? "Adding…"
    : soldOut
      ? "Sold out"
      : !variant
        ? "Unavailable in this combination"
        : displayPrice
          ? `${isSubscribed ? "Subscribe" : "Add to cart"} · ${formatMoney(displayPrice)}`
          : "Add to cart";

  return (
    <View className="mt-1 gap-5">
      {product.options.map((option) =>
        // A single option called "Title" with one value is Shopify's stand-in
        // for "this product has no options".
        option.optionValues.length <= 1 ? null : (
          <View key={option.name}>
            <Text className="mb-2 text-sm font-semibold text-foreground">
              {option.name}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {option.optionValues.map((value) => {
                const candidate = withOption(selected, option.name, value.name);
                const match = findVariantByOptions(product.variants.nodes, candidate);
                const checked = selected.some(
                  (o) => o.name === option.name && o.value === value.name,
                );
                const days = parseSupplyDays(value.name);
                const perDay =
                  days && match
                    ? formatMoney({
                        amount: (Number(match.price.amount) / days).toFixed(2),
                        currencyCode: match.price.currencyCode,
                      })
                    : null;

                return (
                  <Pressable
                    key={value.name}
                    onPress={() => setSelected(candidate)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: checked }}
                    // Sold-out combinations stay selectable — a shopper who
                    // wants one needs to select it and be told it is gone.
                    accessibilityLabel={
                      match && !match.availableForSale
                        ? `${value.name}, sold out`
                        : perDay
                          ? `${value.name}, ${perDay} per day`
                          : value.name
                    }
                    className={`min-h-11 justify-center rounded-lg border px-3.5 py-2 ${
                      checked
                        ? "border-selection-border bg-selection-surface"
                        : "border-border bg-surface"
                    }`}
                  >
                    <Text
                      className={`text-sm ${
                        match && !match.availableForSale
                          ? "text-foreground-muted line-through"
                          : "text-foreground"
                      } ${checked ? "font-semibold" : "font-medium"}`}
                    >
                      {value.name}
                    </Text>
                    {perDay ? (
                      <Text className="mt-0.5 text-xs text-foreground-muted">
                        {perDay} / day
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ),
      )}

      {allocations.length > 0 ? (
        <View>
          <Text className="mb-2 text-sm font-semibold text-foreground">
            Purchase options
          </Text>
          <View className="gap-2.5">
            <Pressable
              onPress={() => setPlanId(ONE_TIME)}
              accessibilityRole="radio"
              accessibilityState={{ selected: !isSubscribed }}
              accessibilityLabel={
                variant?.price
                  ? `One-time purchase, ${formatMoney(variant.price)}`
                  : "One-time purchase"
              }
              className={`min-h-12 flex-row items-center justify-between rounded-lg border px-3.5 py-3 ${
                !isSubscribed
                  ? "border-selection-border bg-selection-surface"
                  : "border-border bg-surface"
              }`}
            >
              <Text className="text-sm font-medium text-foreground">
                One-time purchase
              </Text>
              {variant?.price ? (
                <Text className="text-sm font-semibold text-foreground">
                  {formatMoney(variant.price)}
                </Text>
              ) : null}
            </Pressable>

            <View
              className={`rounded-lg border ${
                isSubscribed
                  ? "border-selection-border bg-selection-surface"
                  : "border-border bg-surface"
              }`}
            >
              <Pressable
                onPress={() => {
                  if (!isSubscribed && firstAllocation) {
                    setPlanId(firstAllocation.sellingPlan.id);
                  }
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSubscribed }}
                accessibilityLabel={
                  subPreviewPrice
                    ? `Subscribe and save, ${formatMoney(subPreviewPrice)}`
                    : "Subscribe and save"
                }
                className="min-h-12 flex-row items-center justify-between px-3.5 py-3"
              >
                <View className="flex-row items-center gap-2">
                  <Text className="text-sm font-medium text-foreground">
                    Subscribe &amp; save
                  </Text>
                  <View className="rounded bg-badge-emerald-surface px-1.5 py-0.5">
                    <Text className="text-[10px] font-semibold uppercase text-badge-emerald-foreground">
                      Flexible
                    </Text>
                  </View>
                </View>
                {subPreviewPrice ? (
                  <Text className="text-sm font-semibold text-success">
                    {formatMoney(subPreviewPrice)}
                  </Text>
                ) : null}
              </Pressable>

              {isSubscribed ? (
                <View className="border-t border-border px-3.5 pb-3.5 pt-3">
                  <Text className="mb-2 text-xs font-medium text-foreground-muted">
                    Delivery cadence
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {allocations.map((allocation) => {
                      const active = effectivePlanId === allocation.sellingPlan.id;
                      return (
                        <Pressable
                          key={allocation.sellingPlan.id}
                          onPress={() => setPlanId(allocation.sellingPlan.id)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          className={`min-h-10 justify-center rounded-md border px-3 py-1.5 ${
                            active
                              ? "border-selection-border bg-surface"
                              : "border-border bg-page"
                          }`}
                        >
                          <Text
                            className={`text-xs ${
                              active
                                ? "font-semibold text-foreground"
                                : "font-medium text-foreground-muted"
                            }`}
                          >
                            {formatCadenceShort(allocation.sellingPlan.name)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text className="mt-2.5 text-xs leading-relaxed text-foreground-muted">
                    Recurring deliveries at your chosen cadence. Skip, pause or cancel
                    anytime before dispatch.
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>
      ) : null}

      <Pressable
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        onPress={() => {
          if (!variant) return;
          addToCart.mutate(
            {
              merchandiseId: variant.id,
              quantity: 1,
              ...(effectivePlanId ? { sellingPlanId: effectivePlanId } : {}),
            },
            { onSuccess: onAdded },
          );
        }}
        className={`min-h-14 items-center justify-center rounded-lg border px-4 py-3.5 ${
          disabled
            ? "border-border bg-ink-300"
            : "border-action-crest bg-action-mid active:opacity-90"
        }`}
      >
        <Text
          className={`text-center text-sm font-semibold ${
            disabled ? "text-foreground-muted" : "text-action-foreground"
          }`}
        >
          {ctaLabel}
        </Text>
      </Pressable>

      {/*
        The sheet sliding up is a visual event VoiceOver does not narrate, and
        an error here is the only thing a shopper can act on. `polite` because
        nothing here is urgent enough to interrupt.
      */}
      {addToCart.isError ? (
        <Text
          accessibilityLiveRegion="polite"
          role="alert"
          className="text-sm text-danger"
        >
          {addToCart.error.message}
        </Text>
      ) : null}

      {displayPrice ? <FreeShippingBar subtotal={displayPrice} variant="inline" /> : null}

      <View className="flex-row justify-around border-y border-border py-3">
        <Text className="text-xs font-medium text-foreground-muted">Next-day UK</Text>
        <Text className="text-xs font-medium text-foreground-muted">30-day returns</Text>
        <Text className="text-xs font-medium text-foreground-muted">Batch COA</Text>
      </View>
    </View>
  );
};
