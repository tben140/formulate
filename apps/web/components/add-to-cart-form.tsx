"use client";

import {
  EVENTS,
  PRODUCT_EVENTS,
  addedToCart,
  addedToCartProperties,
  numericId,
  productRef,
} from "@formulate/analytics";
import {
  ONE_TIME,
  defaultSelectedOptions,
  displayPrice as priceForSelection,
  effectivePlanId as resolvePlanId,
  findVariantByOptions,
  formatMoney,
  addButtonLabel,
  plansForPack,
  purchasableAllocations,
  purchaseCards,
  RENEWAL_SHORT,
  renewalTerms,
  savingMessage,
  SUBSCRIPTION_PERKS,
  planDisplayName,
  deliveryPromise,
  expressCheckoutOnProduct,
  FREE_GIFT_CONDITION,
  FREE_GIFT_LABEL,
  FREE_GIFT_PRICE,
  freeGiftFor,
  GUARANTEE_TITLE,
  REFUND_POLICY_PATH,
  selectionStatus,
  withOption,
  type ProductByHandleResult,
  type SelectedOption,
} from "@formulate/shopify";
import Link from "@/components/link";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { addToCart, type CartActionState } from "@/app/actions/cart";
import { EXPRESS_VARIANT_PARAM } from "@/lib/express-stopped";
import { track } from "@/lib/klaviyo";
import { analytics } from "@/lib/product-analytics";

import { AnalyticsIdField } from "./analytics-id-field";
import { BackInStockForm } from "./back-in-stock-form";
import { useCartUi } from "./cart-provider";
import { ShopPayProductButton } from "./shop-pay-button";

type Product = NonNullable<ProductByHandleResult["product"]>;

/**
 * Lives here rather than beside the action, because a `"use server"` module may
 * only export async functions — exporting this object from there compiles and
 * builds cleanly, then throws on the first request.
 */
const IDLE: CartActionState = { status: "idle" };

/**
 * The variant Shop Pay was refused for, when it sent the shopper back here
 * (app/cart/[lines]). Read from the address rather than `useSearchParams`, so
 * the product page can still be prerendered.
 */
const returnedVariantId = () =>
  new URLSearchParams(window.location.search).get(EXPRESS_VARIANT_PARAM);
const noSubscription = () => () => {};

/**
 * Variant pickers, subscribe-and-save, and add to cart.
 *
 * The selection rules live in `packages/shopify` and are shared with mobile;
 * only the rendering is here. See docs/adr/0005-parity-means-design-not-data.md.
 */
// Over fallow's complexity limits since the CRO rewrite (#141), which predates
// the gate. Splitting the buy box needs checking in a browser: to do.
// fallow-ignore-next-line complexity
export const AddToCartForm = ({
  product,
  returnedVariantId: returnedOnServer = null,
}: {
  readonly product: Product;
  /** The same, from the server, so the page is right without JavaScript too. */
  readonly returnedVariantId?: string | null;
}) => {
  const { openCart, siteOrigin } = useCartUi();
  const [state, formAction, pending] = useActionState(addToCart, IDLE);

  const [chosen, setSelected] = useState<readonly SelectedOption[] | null>(null);
  // Fixed at the start: a refresh can bring news that this variant sold out,
  // which the form should say, not quietly move the shopper to another one.
  const [initial] = useState(() => defaultSelectedOptions(product.variants.nodes));
  const returnedVariant = useSyncExternalStore(
    noSubscription,
    returnedVariantId,
    () => returnedOnServer,
  );
  const selected =
    chosen ??
    product.variants.nodes.find(({ id }) => numericId(id) === returnedVariant)
      ?.selectedOptions ??
    initial;

  const variant = findVariantByOptions(product.variants.nodes, selected);

  /*
   * Only plans whose group is owned by an installed app.
   *
   * ⚠️ Skipping this filter is not cosmetic. This store's ski wax offers five
   * selling plan groups and four of them are Shopify seed data that no app
   * manages — they add to the cart and complete at checkout, then never charge
   * or ship again. See `hasOwningApp` in packages/shopify.
   */
  const allocations = variant
    ? plansForPack(
        purchasableAllocations(
          product.sellingPlanGroups.nodes,
          variant.sellingPlanAllocations.nodes,
        ),
        // The pack size sets the plan: a 90-day pack offers the 90-day plan.
        variant,
        product.variants.nodes,
        !product.variants.pageInfo.hasNextPage &&
          !product.variants.nodes.some(
            (sibling) =>
              sibling.availableForSale &&
              sibling.sellingPlanAllocations.pageInfo.hasNextPage,
          ),
      )
    : [];

  const [planId, setPlanId] = useState<string>(ONE_TIME);

  /*
   * A plan offered on one variant may not exist on another, so the shopper's
   * choice has to fall back to one-time when they move somewhere it is not
   * available — otherwise add-to-cart sends a plan id the variant has no
   * allocation for and Shopify rejects it.
   *
   * Derived during render rather than reset in an effect. An effect would cause
   * a second render pass, and — more usefully — it would *destroy* the choice:
   * this way `planId` survives, so switching to a variant without the plan and
   * back again restores what they picked.
   */
  const effectivePlanId = resolvePlanId(allocations, planId);

  /*
   * Opens on the token rather than on status, so adding the same product twice
   * reopens a drawer the shopper closed in between.
   *
   * `Added to Cart` fires here rather than inside the Server Action, because
   * Klaviyo onsite is a browser API and the action runs on the server. The
   * action hands back the updated cart precisely so this can build the payload
   * without a second request.
   */
  useEffect(() => {
    if (state.status !== "success") return;
    // The drawer covers this form's own message, so it shows it too.
    openCart(state.message);

    const line = state.cart?.lines.nodes.find((l) => l.id === state.addedLineId);
    const quantity = state.addedQuantity ?? 1;
    if (state.cart && line && quantity > 0) {
      track(EVENTS.addedToCart, addedToCart(state.cart, line, siteOrigin, quantity));
      const added = addedToCartProperties(line, quantity);
      if (added) analytics()?.capture(PRODUCT_EVENTS.addedToCart, added);
    }
  }, [
    state.token,
    state.status,
    state.cart,
    state.addedLineId,
    state.addedQuantity,
    state.message,
    openCart,
    siteOrigin,
  ]);

  // Each option as a card, plans first and one-time last (purchase-cards.ts).
  // A plan ships whole packs, and sets the quantity: three 30-day packs every
  // 90 days, or one 90-day pack.
  const cards = purchaseCards(variant, allocations);
  const chosenCard = cards.find((card) => card.id === effectivePlanId);
  const quote = chosenCard?.quote ?? null;
  // This selection's free gift, in stock: added nested under it (free-gift.ts).
  const gift =
    process.env.NEXT_PUBLIC_GIFT_CHECKOUT_VERIFIED === "true"
      ? freeGiftFor(product, variant)
      : null;
  // The selection rules are shared with the app (packages/shopify,
  // SHO-127); only the words and the rendering are this surface's.
  const displayPrice = quote?.price ?? priceForSelection(variant, allocations, planId);
  const chosenPlan = allocations.find((a) => a.sellingPlan.id === effectivePlanId);
  const planName = chosenPlan ? planDisplayName(chosenPlan.sellingPlan) : null;
  const status = selectionStatus(variant);
  const soldOut = status === "soldOut";

  const buttonLabel = pending
    ? "Adding…"
    : soldOut
      ? "Sold out"
      : status === "unavailable"
        ? "Unavailable in this combination"
        : addButtonLabel(chosenCard);

  // Nothing to add: no variant for this combination, or it's sold out.
  const unavailable = status !== "available";

  const primaryButton = useRef<HTMLButtonElement>(null);
  const stickyVisible = useOffScreen(primaryButton);

  return (
    <>
      <form
        action={formAction}
        // The buttons are never natively `disabled` (see below), so the form
        // refuses here instead: a second submit while one is in flight would add
        // the item twice, and there's nothing to add when it's unavailable.
        // React skips the action when onSubmit prevents default.
        onSubmit={(event) => {
          if (pending || unavailable) event.preventDefault();
        }}
        className="mt-6"
      >
        <input type="hidden" name="merchandiseId" value={variant?.id ?? ""} />
        <AnalyticsIdField />
        <input type="hidden" name="sellingPlanId" value={effectivePlanId} />
        <input type="hidden" name="quantity" value={quote?.units ?? 1} />
        <input type="hidden" name="giftId" value={gift?.id ?? ""} />

        {product.options.map((option) => {
          // A single option called "Title" with one value is Shopify's stand-in
          // for "this product has no options". Rendering it produces a pointless
          // one-choice radio group on most products.
          if (option.optionValues.length <= 1) return null;
          const current = selected.find((o) => o.name === option.name)?.value;
          // Values with a swatch set in the admin show it, above their name.
          const swatches = option.optionValues.some((value) => value.swatch);
          return (
            <fieldset key={option.name} className="mb-5">
              {/* The choice beside the name, so it reads without scanning. */}
              <legend className="mb-2 text-xs font-semibold tracking-wide uppercase">
                {option.name}
                {current ? (
                  <span className="font-normal tracking-normal normal-case">
                    : {current}
                  </span>
                ) : null}
              </legend>
              <div className={`flex flex-wrap ${swatches ? "gap-3" : "gap-2"}`}>
                {/* fallow-ignore-next-line complexity */}
                {option.optionValues.map((value) => {
                  const candidate = withOption(selected, option.name, value.name);
                  const match = findVariantByOptions(product.variants.nodes, candidate);
                  const checked = current === value.name;
                  const soldOut = match && !match.availableForSale;
                  const image = value.swatch?.image?.previewImage?.url;

                  return (
                    // The radio is sr-only, so the global :focus-visible outline
                    // would draw on a clipped 1px box. The label shows it instead,
                    // matching the theme's .product-form__pill (WCAG 2.4.7).
                    <label
                      key={value.name}
                      className={
                        swatches
                          ? `flex w-16 cursor-pointer flex-col items-center gap-1 rounded-md text-center text-xs has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${
                              checked ? "font-medium" : ""
                            } ${soldOut ? "text-foreground-muted line-through" : ""}`
                          : `cursor-pointer rounded-md border px-3 py-2 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${
                              checked
                                ? "border-brand-600 bg-brand-50 font-medium"
                                : "border-border hover:border-foreground-muted"
                            } ${
                              // Muted grey on the selected card's brand-50 is 4.34:1,
                              // under AA's 4.5:1, so a selected sold-out value keeps
                              // full-strength text and relies on the line-through.
                              soldOut
                                ? `line-through ${checked ? "" : "text-foreground-muted"}`
                                : ""
                            }`
                      }
                    >
                      <input
                        type="radio"
                        name={`option-${option.name}`}
                        value={value.name}
                        checked={checked}
                        onChange={() => {
                          setSelected(candidate);
                          if (match) {
                            analytics()?.capture(PRODUCT_EVENTS.variantSelected, {
                              ...productRef(product),
                              variant_id: numericId(match.id),
                              variant_title: match.title,
                            });
                          }
                        }}
                        className="sr-only"
                      />
                      {swatches ? (
                        <span
                          aria-hidden="true"
                          className={`block h-12 w-12 rounded-full border bg-surface bg-cover bg-center ring-offset-2 ring-offset-surface ${
                            checked
                              ? "border-transparent ring-2 ring-brand-600"
                              : "border-border"
                          } ${soldOut ? "opacity-50" : ""}`}
                          style={{
                            backgroundColor: value.swatch?.color ?? undefined,
                            backgroundImage: image ? `url(${image})` : undefined,
                          }}
                        />
                      ) : null}
                      {value.name}
                      {/*
                      Sold-out combinations stay selectable. A shopper who wants
                      one needs to be able to select it and be told it is gone —
                      hiding it just makes the product look like it never
                      existed.
                    */}
                      {soldOut ? <span className="sr-only"> (sold out)</span> : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        {allocations.length > 0 ? (
          <fieldset className="mb-5">
            <legend className="mb-2 text-xs font-semibold tracking-wide uppercase">
              Purchase options
            </legend>
            {/*
            Plans first, as cards; one-time last, a card of its own and the
            default. Nothing is chosen for the shopper (purchase-cards.ts).
          */}
            <div className="space-y-2">
              {cards.map((card) => {
                const chosen = effectivePlanId === card.id;
                const plan = card.id !== ONE_TIME;
                return (
                  <label
                    key={card.id || "one-time"}
                    className={`block cursor-pointer rounded-lg border-2 px-4 py-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${
                      chosen
                        ? "border-brand-600 bg-brand-50"
                        : "border-border hover:border-foreground-muted"
                    }`}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <input
                          type="radio"
                          name="purchase-option"
                          value={card.id}
                          checked={chosen}
                          onChange={() => {
                            setPlanId(card.id);
                            analytics()?.capture(PRODUCT_EVENTS.sellingPlanSelected, {
                              ...productRef(product),
                              // The plan's own name, as the batch records it, not the card's title.
                              selling_plan: plan
                                ? (allocations.find((a) => a.sellingPlan.id === card.id)
                                    ?.sellingPlan.name ?? card.title)
                                : null,
                            });
                          }}
                          className="h-4 w-4 accent-brand-600"
                        />
                        <span className="text-base font-semibold">{card.title}</span>
                        {card.savePercent ? (
                          <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-surface">
                            Save {card.savePercent}%
                          </span>
                        ) : null}
                        {card.bestValue ? (
                          <span className="rounded-full border border-brand-600 px-2 py-0.5 text-xs font-semibold text-brand-700">
                            Best value
                          </span>
                        ) : null}
                      </span>
                      {/*
                      Full-strength text throughout: muted grey on brand-50 is
                      4.34:1, under AA's 4.5:1. The leading spaces are for the
                      accessible name ("…Save 15% One-time price £47.85
                      Subscription price £40.68"), not the layout.
                    */}
                      <span className="flex shrink-0 flex-col items-end text-right font-mono">
                        {card.quote.saving ? (
                          // The one-time price for the same supply, on sale now:
                          // a real comparison, not a "was" price
                          // (subscribe-and-save.ts).
                          <s className="text-xs">
                            <span className="sr-only"> One-time price </span>
                            {formatMoney(card.quote.oneTime)}
                          </s>
                        ) : null}
                        <span className="text-lg font-medium">
                          {plan && card.quote.saving ? (
                            <span className="sr-only"> Subscription price </span>
                          ) : null}
                          {` ${formatMoney(card.quote.price)}`}
                        </span>
                      </span>
                    </span>
                    <span className="mt-1 flex justify-between gap-3 pl-6 text-xs">
                      <span>{card.detail}</span>
                      {card.perDay ? (
                        <span className="shrink-0 font-mono">{` ${card.perDay}`}</span>
                      ) : null}
                    </span>
                    {chosen && plan ? (
                      // What subscribing gives, on the chosen plan only.
                      <ul className="mt-3 space-y-1 border-t border-border pt-3 pl-6">
                        {[
                          ...(card.quote.saving
                            ? [savingMessage(card.quote.saving)]
                            : []),
                          ...SUBSCRIPTION_PERKS,
                        ].map((perk) => (
                          <li key={perk} className="flex gap-2">
                            <span aria-hidden="true" className="text-brand-600">
                              ✓
                            </span>
                            {perk}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {gift ? (
          // The free gift, styled as a purchase option but not one to choose:
          // it comes with whichever option is picked (free-gift.ts). Its
          // condition is stated on it, where it's offered.
          <div className="mb-5 flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-3">
              {gift.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={gift.image.url}
                  alt=""
                  width={40}
                  height={40}
                  className="h-10 w-10 shrink-0 rounded-md border border-border object-cover"
                />
              ) : null}
              <span className="flex min-w-0 flex-col">
                <span className="text-xs font-medium text-brand-600">
                  {FREE_GIFT_LABEL}
                </span>
                <span>{gift.product.title}</span>
                <span className="text-xs text-foreground-muted">
                  {FREE_GIFT_CONDITION}
                </span>
              </span>
            </span>
            <span className="shrink-0 font-mono text-brand-600">{FREE_GIFT_PRICE}</span>
          </div>
        ) : null}

        {displayPrice ? (
          allocations.length > 0 ? (
            // The cards carry the price; this is what applies to every option.
            <p className="mb-4 text-sm text-foreground-muted">{deliveryPromise()}</p>
          ) : (
            // DM Mono ships in 400 and 500 only; semibold would be synthesised.
            <div className="mb-4">
              <p className="font-mono text-2xl font-medium">
                {formatMoney(displayPrice)}
              </p>
              <p className="mt-1 text-sm text-foreground-muted">
                {chosenCard?.perDay} · {deliveryPromise()}
              </p>
            </div>
          )
        ) : null}

        {/*
        ⚠️ `aria-disabled`, never `disabled` (SHO-134). A focused button that
        becomes disabled drops focus to <body>, so the cart drawer, which
        returns focus to whatever had it when it opened, would send a keyboard
        user back to the top of the page on close. That happens while an add is
        in flight, and also after one: adding the last unit in stock
        revalidates the page, the variant comes back sold out, and the button
        that has focus would turn disabled in the same render.
      */}
        <button
          ref={primaryButton}
          type="submit"
          aria-disabled={pending || unavailable || undefined}
          data-unavailable={unavailable || undefined}
          className="w-full rounded-md bg-brand-600 px-4 py-3 text-sm font-semibold text-surface hover:bg-brand-700 aria-disabled:cursor-wait data-unavailable:cursor-not-allowed data-unavailable:bg-ink-300 data-unavailable:hover:bg-ink-300"
        >
          {buttonLabel}
        </button>

        {variant && !unavailable && expressCheckoutOnProduct(effectivePlanId) ? (
          // Express checkout, one-time purchases only: Shop Pay can skip
          // checkout, where the subscription terms are shown, and its cart
          // permalink can't carry a plan (packages/shopify/src/express-checkout.ts).
          // The permalink is this site's own /cart/{id}:{qty} (app/cart/[lines]).
          <div className="mt-2">
            <ShopPayProductButton
              variants={[{ id: variant.id, quantity: quote?.units ?? 1 }]}
              // Without JavaScript the link can't follow the options above.
              buys={product.variants.nodes.length > 1 ? variant.title : undefined}
              // Not while an add is in flight: a second, separate checkout
              // mid-update would confuse which purchase happened.
              disabled={pending}
              width="100%"
              borderRadius="8px"
            />
          </div>
        ) : null}

        {effectivePlanId && displayPrice && planName ? (
          // The renewal terms, before purchase and next to the button
          // (California's Automatic Renewal Law; the UK's DMCC subscription
          // rules from 2027).
          <p className="mt-2 text-xs text-foreground-muted">
            {renewalTerms(
              displayPrice,
              planName,
              quote?.later,
              quote?.units,
              quote?.pack,
            )}
          </p>
        ) : null}

        {/*
        The guarantee, where the decision is made. Links to the refund policy,
        which is what it promises (packages/shopify/src/guarantee.ts).
      */}
        <p className="mt-3 flex items-center justify-center gap-2 text-sm text-foreground">
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            className="h-4 w-4 shrink-0 fill-none stroke-current stroke-2 text-brand-600"
          >
            <path d="M10 2 3.5 4.5v5c0 4 2.8 7 6.5 8.5 3.7-1.5 6.5-4.5 6.5-8.5v-5L10 2Z" />
            <path d="m7 10 2 2 4-4" />
          </svg>
          <Link
            href={REFUND_POLICY_PATH}
            className="underline underline-offset-2 hover:no-underline"
          >
            {GUARANTEE_TITLE}
          </Link>
        </p>

        {/*
        The drawer opening is a visual event a screen reader does not narrate,
        and errors here are the only ones a shopper can act on — so both are
        announced. `polite` rather than `assertive`: nothing here is urgent
        enough to interrupt.
      */}
        {/*
        Inside the same form and fed by the same render, so it cannot disagree
        with the controls above: one state, two views of it (SHO-117). Its
        button submits this form, with the same variant and plan.
      */}
        <StickyAddToCart
          visible={stickyVisible}
          title={product.title}
          variantTitle={
            variant && variant.title !== "Default Title" ? variant.title : null
          }
          planName={chosenCard && effectivePlanId ? chosenCard.title : null}
          price={displayPrice ? formatMoney(displayPrice) : null}
          buttonLabel={buttonLabel}
          unavailable={unavailable}
          busy={pending}
          error={state.status === "error" ? (state.message ?? null) : null}
          returnFocusTo={primaryButton}
        />

        <p role="status" aria-live="polite" className="mt-3 text-sm">
          {state.status === "error" ? (
            <span className="text-danger">{state.message}</span>
          ) : state.status === "success" ? (
            // A message on success means fewer were added than asked for, which
            // the shopper needs to notice — so it is not styled as a success.
            state.message ? (
              <span className="text-foreground">{state.message}</span>
            ) : (
              <span className="text-success">Added to your cart.</span>
            )
          ) : null}
        </p>
      </form>

      {soldOut && variant ? (
        <BackInStockForm
          key={variant.id}
          variantId={variant.id}
          itemName={
            variant.title === "Default Title"
              ? product.title
              : `${product.title}, ${variant.title}`
          }
        />
      ) : null}
    </>
  );
};

/**
 * True while `target` is not on screen, above or below.
 *
 * An IntersectionObserver rather than a scroll-position threshold: a threshold
 * is a number that silently goes wrong when anything above the button changes
 * height.
 *
 * Either direction, not only "scrolled past". On a phone this PDP is image
 * first and the button sits near the end: measured on Whey Protein at 390px,
 * the button starts 993px down a 1,308px page and is still on screen at the
 * bottom of the scroll. A bar that waited for the button to leave upwards
 * would never appear. What it is for here is the opposite case: a shopper
 * looking at the product above the button.
 */
const useOffScreen = (target: React.RefObject<HTMLElement | null>): boolean => {
  const [offScreen, setOffScreen] = useState(false);

  useEffect(() => {
    const element = target.current;
    if (!element) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setOffScreen(!entry.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [target]);

  return offScreen;
};

/** Tailwind's `md`. The bar is a small-viewport affordance only. */
const SMALL_VIEWPORT = "(max-width: 767px)";

/**
 * Whether a media query matches, kept current: rotating a phone or tablet can
 * cross `md`, and the bar's page padding has to follow.
 */
const useMediaQuery = (query: string): boolean =>
  useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    // On the server there is no viewport: no bar, so no padding.
    () => false,
  );

// fallow-ignore-next-line complexity
const StickyAddToCart = ({
  visible,
  title,
  variantTitle,
  planName,
  price,
  buttonLabel,
  unavailable,
  busy,
  error,
  returnFocusTo,
}: {
  readonly visible: boolean;
  readonly title: string;
  readonly variantTitle: string | null;
  readonly planName: string | null;
  readonly price: string | null;
  readonly buttonLabel: string;
  /** Nothing to add. aria-disabled, never disabled: see the main button. */
  readonly unavailable: boolean;
  /** An add is in flight. aria-disabled too. */
  readonly busy: boolean;
  /** A failed add's message, shown in the bar too: the form's own is off screen. */
  readonly error: string | null;
  /** Where focus goes if the bar hides while it holds focus. */
  readonly returnFocusTo: React.RefObject<HTMLElement | null>;
}) => {
  const bar = useRef<HTMLDivElement>(null);
  const small = useMediaQuery(SMALL_VIEWPORT);

  /*
   * Pads the page by the bar's height while it shows, so it never sits on top
   * of the last line of content (the footer's sign-up). Only on small
   * viewports, where the bar exists at all. Follows the viewport crossing `md`
   * (rotation) and the bar's own height (an error line), not just `visible`.
   */
  useEffect(() => {
    const element = bar.current;
    if (!visible || !small || !element) return;

    const previous = document.body.style.paddingBottom;
    const pad = () => {
      document.body.style.paddingBottom = `${element.offsetHeight}px`;
    };
    pad();
    const observer = new ResizeObserver(pad);
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.body.style.paddingBottom = previous;
    };
  }, [visible, small]);

  /*
   * The bar goes inert as it hides. If its button had focus (a keyboard or
   * screen reader user who just used it), focus would fall back to <body>, the
   * top of the page. The main button is on screen by then, by definition, so
   * focus moves there instead.
   */
  useEffect(() => {
    if (visible) return;
    if (bar.current?.contains(document.activeElement)) {
      returnFocusTo.current?.focus({ preventScroll: true });
    }
  }, [visible, returnFocusTo]);

  const detail = [variantTitle, planName].filter(Boolean).join(" · ");

  return (
    <div
      ref={bar}
      // Out of the tab order and the accessibility tree while hidden. Two live
      // "Add to cart" buttons, one of them invisible, would be worse than one.
      inert={!visible}
      className={`fixed inset-x-0 bottom-0 z-10 border-t border-border bg-surface px-4 py-3 transition-transform duration-200 motion-reduce:transition-none md:hidden ${
        visible ? "translate-y-0" : "translate-y-full"
      }`}
    >
      {/*
        Not a live region: the form's status line already announces the error,
        and two would read it twice. This is for sighted shoppers, who can't
        see that line while the bar is up.
      */}
      {error ? <p className="mb-2 text-sm text-danger">{error}</p> : null}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{title}</p>
          <p className="truncate text-xs text-foreground-muted">
            {[detail, price].filter(Boolean).join(" — ")}
          </p>
        </div>
        <button
          type="submit"
          aria-disabled={busy || unavailable || undefined}
          data-unavailable={unavailable || undefined}
          // Starts with the visible text, so voice control users can say what
          // they see (WCAG 2.5.3), and adds the product so a screen reader's
          // list of buttons can tell this one from the main button.
          aria-label={`${buttonLabel}, ${title}${variantTitle ? `, ${variantTitle}` : ""}`}
          className="shrink-0 rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-surface hover:bg-brand-700 aria-disabled:cursor-wait data-unavailable:cursor-not-allowed data-unavailable:bg-ink-300 data-unavailable:hover:bg-ink-300"
        >
          {buttonLabel}
        </button>
      </div>
      {planName ? (
        // This button buys too, so the renewal terms come with it, in brief
        // (the full terms are beside the main button).
        <p className="mt-1 text-xs text-foreground-muted">{RENEWAL_SHORT}</p>
      ) : null}
    </div>
  );
};
