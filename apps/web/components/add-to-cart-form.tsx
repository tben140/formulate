"use client";

import { EVENTS, addedToCart } from "@formulate/analytics";
import {
  FREE_SHIPPING_THRESHOLD,
  defaultSelectedOptions,
  findVariantByOptions,
  formatMoney,
  purchasableAllocations,
  withOption,
  type MoneyLike,
  type ProductByHandleResult,
  type SelectedOption,
} from "@formulate/shopify";
import { useActionState, useEffect, useRef, useState } from "react";

import { addToCart, type CartActionState } from "@/app/actions/cart";
import { track } from "@/lib/klaviyo";

import { useCartUi } from "./cart-provider";
import { FreeShippingBar } from "./free-shipping-bar";
import { JewelBadge } from "./jewel-badge";
import { VermilionCta } from "./vermilion-cta";

type Product = NonNullable<ProductByHandleResult["product"]>;

/** Sentinel for "buy it once". Not a selling plan id, so the action skips it. */
const ONE_TIME = "";

/**
 * Lives here rather than beside the action, because a `"use server"` module may
 * only export async functions — exporting this object from there compiles and
 * builds cleanly, then throws on the first request.
 */
const IDLE: CartActionState = { status: "idle" };

/** Extracts a day count from labels like "30 days", "90-day supply", or "60 day subscription". */
const parseSupplyDays = (text: string): number | null => {
  const match = /(\d+)\s*-?\s*days?/i.exec(text);
  if (!match?.[1]) return null;
  const days = Number.parseInt(match[1], 10);
  return Number.isFinite(days) && days > 0 ? days : null;
};

const formatPerDay = (
  money: MoneyLike | null | undefined,
  days: number | null,
): string | null => {
  if (!money || !days || days <= 0) return null;
  const amount = Number.parseFloat(money.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return `${formatMoney({ amount: (amount / days).toFixed(2), currencyCode: money.currencyCode })}/day`;
};

const computeDiscountPercent = (
  regular: MoneyLike | null | undefined,
  discounted: MoneyLike | null | undefined,
): number | null => {
  if (!regular || !discounted || regular.currencyCode !== discounted.currencyCode)
    return null;
  const base = Number.parseFloat(regular.amount);
  const sub = Number.parseFloat(discounted.amount);
  if (!Number.isFinite(base) || !Number.isFinite(sub) || base <= 0 || sub >= base)
    return null;
  return Math.round(((base - sub) / base) * 100);
};

const cadenceLabel = (planName: string): string => {
  const days = parseSupplyDays(planName);
  return days ? `Every ${days} days` : planName;
};

/**
 * Variant pickers, UK DMCCA-compliant subscribe-and-save with animated cadence
 * expansion, Brushed Vermilion CTA, live delivery progress and viewport-aware
 * sticky mobile add-to-cart bar.
 *
 * The selection rules live in `packages/shopify` and are shared with mobile;
 * only the rendering is here. See docs/adr/0005-parity-means-design-not-data.md.
 */
export const AddToCartForm = ({ product }: { readonly product: Product }) => {
  const { openCart, storeDomain } = useCartUi();
  const [state, formAction, pending] = useActionState(addToCart, IDLE);

  const formRef = useRef<HTMLFormElement | null>(null);
  const ctaWrapRef = useRef<HTMLDivElement | null>(null);
  const subExtraRef = useRef<HTMLDivElement | null>(null);

  const [selected, setSelected] = useState<readonly SelectedOption[]>(() =>
    defaultSelectedOptions(product.variants.nodes),
  );
  // UK DMCCA 2024: always default to one-time purchase, never pre-select Subscribe.
  const [purchaseMode, setPurchaseMode] = useState<"one" | "sub">("one");
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [mainCtaVisible, setMainCtaVisible] = useState(true);

  const variant = findVariantByOptions(product.variants.nodes, selected);

  /*
   * Only plans whose group is owned by an installed app.
   *
   * ⚠️ Skipping this filter is not cosmetic. Seed selling plan groups not owned
   * by an installed app complete at checkout and never charge or ship again.
   * See `hasOwningApp` in packages/shopify.
   */
  const allocations = variant
    ? purchasableAllocations(
        product.sellingPlanGroups.nodes,
        variant.sellingPlanAllocations.nodes,
      )
    : [];

  const activeSubAllocation =
    allocations.find((a) => a.sellingPlan.id === selectedPlanId) ??
    allocations[0] ??
    null;

  const isSubscribe = purchaseMode === "sub" && activeSubAllocation !== null;
  const effectivePlanId = isSubscribe ? activeSubAllocation.sellingPlan.id : ONE_TIME;

  // Keep collapsed cadence controls inert so keyboard focus never enters hidden pills.
  useEffect(() => {
    const el = subExtraRef.current;
    if (!el) return;
    el.inert = !isSubscribe;
  }, [isSubscribe]);

  // Hide the mobile sticky CTA whenever the primary buy button is in the viewport.
  useEffect(() => {
    const target = ctaWrapRef.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setMainCtaVisible(entry.isIntersecting);
      },
      { threshold: 0.15 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  /*
   * Opens on the token rather than on status, so adding the same product twice
   * reopens a drawer the shopper closed in between.
   */
  useEffect(() => {
    if (state.status !== "success") return;
    openCart();

    const line = state.cart?.lines.nodes.find((l) => l.id === state.addedLineId);
    if (state.cart && line) {
      track(EVENTS.addedToCart, addedToCart(state.cart, line, storeDomain));
    }
  }, [state.token, state.status, state.cart, state.addedLineId, openCart, storeDomain]);

  const supplyDays = selected.reduce<number | null>(
    (acc, opt) => acc ?? parseSupplyDays(opt.value),
    null,
  );

  const oneTimePrice = variant?.price ?? null;
  const subscribePrice = activeSubAllocation?.priceAdjustments[0]?.price ?? oneTimePrice;
  const displayPrice = isSubscribe ? subscribePrice : oneTimePrice;
  const discountPct = computeDiscountPercent(oneTimePrice, subscribePrice);
  const oneTimePerDay = formatPerDay(oneTimePrice, supplyDays);
  const subPerDay = formatPerDay(subscribePrice, supplyDays);
  const confirmedToken = state.status === "success" ? state.token : 0;
  const soldOut = Boolean(variant && !variant.availableForSale);

  const selectOptionValue = (optionName: string, valueName: string) => {
    const nextSelected = withOption(selected, optionName, valueName);
    setSelected(nextSelected);

    // Auto-sync subscription cadence when the shopper switches pack supply duration.
    const nextDays = parseSupplyDays(valueName);
    const nextVariant = findVariantByOptions(product.variants.nodes, nextSelected);
    if (nextDays && nextVariant) {
      const nextAllocs = purchasableAllocations(
        product.sellingPlanGroups.nodes,
        nextVariant.sellingPlanAllocations.nodes,
      );
      const matchingCadence = nextAllocs.find(
        (a) => parseSupplyDays(a.sellingPlan.name) === nextDays,
      );
      if (matchingCadence) {
        setSelectedPlanId(matchingCadence.sellingPlan.id);
      }
    }
  };

  // Detect a 90-day pack upgrade option that clears the £40 free UK delivery threshold.
  const ninetyDayUpgrade = (() => {
    if (supplyDays === 90) return null;
    const threshold = Number.parseFloat(FREE_SHIPPING_THRESHOLD.amount);
    for (const opt of product.options) {
      for (const val of opt.optionValues) {
        if (parseSupplyDays(val.name) !== 90) continue;
        const candidate = withOption(selected, opt.name, val.name);
        const match = findVariantByOptions(product.variants.nodes, candidate);
        if (!match || !match.availableForSale) continue;
        const price = Number.parseFloat(match.price.amount);
        if (Number.isFinite(price) && price >= threshold) {
          return { optionName: opt.name, valueName: val.name };
        }
      }
    }
    return null;
  })();

  const activeIntervalLabel = activeSubAllocation
    ? cadenceLabel(activeSubAllocation.sellingPlan.name)
    : "";
  const freeDeliveryUnlocked =
    displayPrice !== null &&
    displayPrice.currencyCode === FREE_SHIPPING_THRESHOLD.currencyCode &&
    Number.parseFloat(displayPrice.amount) >=
      Number.parseFloat(FREE_SHIPPING_THRESHOLD.amount);

  return (
    <>
      <form ref={formRef} action={formAction} className="mt-4">
        <input type="hidden" name="merchandiseId" value={variant?.id ?? ""} />
        <input type="hidden" name="sellingPlanId" value={effectivePlanId} />

        {product.options.map((option) =>
          // A single option called "Title" with one value is Shopify's stand-in
          // for "this product has no options".
          option.optionValues.length <= 1 ? null : (
            <fieldset key={option.name} className="mb-4">
              <legend className="mb-2 text-xs font-semibold tracking-wide text-foreground">
                {option.name}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {option.optionValues.map((value) => {
                  const candidate = withOption(selected, option.name, value.name);
                  const match = findVariantByOptions(product.variants.nodes, candidate);
                  const checked = selected.some(
                    (o) => o.name === option.name && o.value === value.name,
                  );
                  const days = parseSupplyDays(value.name);
                  const perDay = match ? formatPerDay(match.price, days) : null;

                  return (
                    <label
                      key={value.name}
                      className={`flex cursor-pointer flex-col justify-between rounded-xl px-3 py-2.5 text-left transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-selection-border ${
                        checked
                          ? "border-2 border-selection-border bg-selection-surface"
                          : "border border-border bg-surface hover:border-border-strong"
                      } ${match && !match.availableForSale ? "opacity-70" : ""}`}
                    >
                      <input
                        type="radio"
                        name={`option-${option.name}`}
                        value={value.name}
                        checked={checked}
                        onChange={() => selectOptionValue(option.name, value.name)}
                        className="sr-only"
                      />
                      <span className="flex items-baseline justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                            match && !match.availableForSale
                              ? "text-foreground-muted line-through"
                              : "text-foreground"
                          }`}
                        >
                          {checked ? (
                            <span
                              aria-hidden="true"
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-selection-border text-[10px] text-on-brand"
                            >
                              ✓
                            </span>
                          ) : null}
                          <span>{value.name}</span>
                        </span>
                        {match ? (
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {formatMoney(match.price)}
                          </span>
                        ) : null}
                      </span>
                      {perDay ? (
                        <span className="mt-1 font-mono text-xs text-foreground-muted">
                          {perDay}
                        </span>
                      ) : null}
                      {match && !match.availableForSale ? (
                        <span className="sr-only"> (sold out)</span>
                      ) : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ),
        )}

        {allocations.length > 0 && activeSubAllocation ? (
          <fieldset className="mb-4">
            <legend className="mb-2 text-xs font-semibold tracking-wide text-foreground">
              Purchase option
            </legend>

            <div className="flex flex-col gap-2">
              {/* One-time purchase (UK DMCCA default). */}
              <div
                role="radio"
                aria-checked={!isSubscribe}
                tabIndex={0}
                onClick={() => setPurchaseMode("one")}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setPurchaseMode("one");
                  }
                }}
                className={`cursor-pointer rounded-xl px-3.5 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-selection-border ${
                  !isSubscribe
                    ? "border-2 border-selection-border bg-selection-surface"
                    : "border border-border bg-surface hover:border-border-strong"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        !isSubscribe ? "border-selection-border" : "border-border-strong"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full bg-selection-border transition-transform duration-200 ${
                          !isSubscribe ? "scale-100" : "scale-0"
                        }`}
                      />
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      One-time purchase
                    </span>
                  </div>
                  <div className="text-right">
                    {oneTimePrice ? (
                      <div className="font-mono text-sm font-semibold text-foreground">
                        {formatMoney(oneTimePrice)}
                      </div>
                    ) : null}
                    {oneTimePerDay ? (
                      <div className="font-mono text-xs text-foreground-muted">
                        {oneTimePerDay}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Single expandable Subscribe card with animated cadence & DMCCA terms. */}
              <div
                role="radio"
                aria-checked={isSubscribe}
                tabIndex={0}
                onClick={() => setPurchaseMode("sub")}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setPurchaseMode("sub");
                  }
                }}
                className={`cursor-pointer rounded-xl px-3.5 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-selection-border ${
                  isSubscribe
                    ? "border-2 border-selection-border bg-selection-surface"
                    : "border border-border bg-surface hover:border-border-strong"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        isSubscribe ? "border-selection-border" : "border-border-strong"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full bg-selection-border transition-transform duration-200 ${
                          isSubscribe ? "scale-100" : "scale-0"
                        }`}
                      />
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      Subscribe
                    </span>
                    {discountPct ? (
                      <JewelBadge material="emerald">{`-${discountPct}%`}</JewelBadge>
                    ) : null}
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="flex items-baseline justify-end gap-1.5 font-mono text-sm font-semibold">
                      {oneTimePrice && discountPct ? (
                        <span className="text-xs font-normal text-foreground-soft line-through">
                          {formatMoney(oneTimePrice)}
                        </span>
                      ) : null}
                      {subscribePrice ? (
                        <span className="text-foreground">
                          {formatMoney(subscribePrice)}
                        </span>
                      ) : null}
                    </div>
                    {subPerDay ? (
                      <div className="font-mono text-xs font-medium text-success">
                        {subPerDay}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Smooth CSS Grid auto-height expansion (0fr <-> 1fr). */}
                <div
                  ref={subExtraRef}
                  data-open={isSubscribe ? "true" : "false"}
                  aria-hidden={!isSubscribe}
                  className="dh-sub-expand"
                >
                  <div className="dh-sub-expand-inner">
                    {allocations.length > 1 ? (
                      <div
                        role="radiogroup"
                        aria-label="Delivery cadence"
                        className="mb-2.5 grid grid-cols-3 gap-1.5"
                      >
                        {allocations.map((allocation) => {
                          const picked =
                            allocation.sellingPlan.id ===
                            activeSubAllocation.sellingPlan.id;
                          return (
                            <button
                              key={allocation.sellingPlan.id}
                              type="button"
                              role="radio"
                              aria-checked={picked}
                              onClick={(event) => {
                                event.stopPropagation();
                                setPurchaseMode("sub");
                                setSelectedPlanId(allocation.sellingPlan.id);
                              }}
                              className={`min-h-10 cursor-pointer rounded-lg px-1 py-1.5 text-center text-[11px] whitespace-nowrap transition-colors sm:px-2 sm:text-xs ${
                                picked
                                  ? "border-2 border-selection-border bg-selection-surface font-semibold text-foreground"
                                  : "border border-border bg-page text-foreground-muted hover:border-border-strong"
                              }`}
                            >
                              {cadenceLabel(allocation.sellingPlan.name)}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {/* UK DMCCA 2024 key pre-contract subscription terms. */}
                    <div className="rounded-lg border border-border bg-surface-muted/80 p-3 text-xs leading-relaxed text-foreground-muted">
                      <div className="mb-1 font-mono text-[10px] font-semibold tracking-wider text-foreground uppercase">
                        Key subscription terms (UK DMCCA)
                      </div>
                      <p>
                        <strong className="font-medium text-foreground">
                          {subscribePrice ? formatMoney(subscribePrice) : ""} charged{" "}
                          {activeIntervalLabel.toLowerCase()}
                        </strong>{" "}
                        (auto-renews) +{" "}
                        {freeDeliveryUnlocked
                          ? "free UK delivery"
                          : "£3.95 UK delivery (free over £40)"}
                        .
                      </p>
                      <p className="mt-0.5">
                        <strong className="font-medium text-foreground">
                          No minimum term.
                        </strong>{" "}
                        1-click cancel in Account · 14-day cooling-off right.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </fieldset>
        ) : displayPrice ? (
          <p className="mb-4 font-mono text-2xl font-semibold">
            {formatMoney(displayPrice)}
          </p>
        ) : null}

        <div ref={ctaWrapRef}>
          <VermilionCta
            oneTimeLabel={
              oneTimePrice
                ? `Add to cart · ${formatMoney(oneTimePrice)} →`
                : "Add to cart →"
            }
            subscribeLabel={
              allocations.length > 0 && subscribePrice
                ? `Subscribe · ${formatMoney(subscribePrice)} →`
                : undefined
            }
            subCaption={
              activeIntervalLabel
                ? `${activeIntervalLabel.toUpperCase()} · CANCEL IN 1 CLICK`
                : undefined
            }
            isSubscribe={isSubscribe}
            disabled={!variant || soldOut}
            pending={pending}
            unavailableLabel={
              soldOut
                ? "Sold out"
                : !variant
                  ? "Unavailable in this combination"
                  : undefined
            }
            confirmedToken={confirmedToken}
          />
        </div>

        {/* Live UK £40 delivery progress + 1-tap 90-day upgrade nudge. */}
        <div className="mt-3 overflow-hidden rounded-xl border border-border bg-surface">
          <FreeShippingBar
            subtotal={displayPrice}
            className="border-b-0 bg-transparent"
            upgradeAction={
              ninetyDayUpgrade ? (
                <button
                  type="button"
                  onClick={() =>
                    selectOptionValue(
                      ninetyDayUpgrade.optionName,
                      ninetyDayUpgrade.valueName,
                    )
                  }
                  className="cursor-pointer font-medium text-link underline underline-offset-2"
                >
                  Switch to 90 days for free delivery &rarr;
                </button>
              ) : undefined
            }
          />
          <div className="border-t border-border bg-surface-muted/50 px-4 py-2 text-xs text-foreground-muted">
            Order before <strong className="font-medium text-foreground">4pm</strong> ·
            Same-day{" "}
            <strong className="font-medium text-foreground">Royal Mail Tracked 24</strong>
          </div>
        </div>

        <p role="status" aria-live="polite" className="mt-3 text-sm">
          {state.status === "error" ? (
            <span className="text-danger">{state.message}</span>
          ) : state.status === "success" ? (
            <span className="text-success">Added to your cart.</span>
          ) : null}
        </p>
      </form>

      {/* Viewport-aware mobile sticky bar — hidden whenever the main CTA is visible. */}
      <div
        data-hidden={mainCtaVisible ? "true" : "false"}
        aria-hidden={mainCtaVisible}
        className="dh-sticky-atc md:hidden"
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-foreground">
              {selected.map((o) => o.value).join(" · ") || product.title}
            </div>
            <div className="font-mono text-xs text-foreground-muted">
              {displayPrice ? formatMoney(displayPrice) : ""} ·{" "}
              {isSubscribe ? activeIntervalLabel : "One-time"}
            </div>
          </div>
          <button
            type="button"
            disabled={!variant || soldOut || pending}
            onClick={() => formRef.current?.requestSubmit()}
            className="dh-vermilion-cta !min-h-11 !w-auto shrink-0 px-5 text-xs"
          >
            <span>
              {pending ? "Adding…" : isSubscribe ? "Subscribe →" : "Add to cart →"}
            </span>
          </button>
        </div>
      </div>
    </>
  );
};
