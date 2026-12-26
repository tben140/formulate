/**
 * What a product card offers beyond its price, the same on every surface:
 * the subscription saving, and whether it can be added straight from the grid.
 *
 * Quick add only for a product with one variant: anything with options
 * (strength, flavour) needs its product page to choose, and so does one sold
 * only by subscription. It adds the one-time purchase; subscribing, with its renewal terms, stays on the product page
 * and in the cart (subscribe-and-save.ts).
 *
 * The saving comes from the variant a shopper would get (the first in stock)
 * and only from a plan an app owns, as on the product page
 * (purchasableAllocations): an orphaned plan can't be bought.
 */

import type { MoneyLike } from "./format-money";
import { purchasableAllocations } from "./product-selection";
import {
  isIntroductoryPlan,
  plansForPack,
  type PlanOptionLike,
  subscriptionSaving,
} from "./subscribe-and-save";

export interface CardOfferLike {
  /** It can only be bought on a plan, so never as quick add's one-time purchase. */
  readonly requiresSellingPlan?: boolean;
  readonly sellingPlanGroups?: {
    readonly nodes: readonly {
      readonly appName?: string | null;
      readonly sellingPlans: { readonly nodes: readonly { readonly id: string }[] };
    }[];
  } | null;
  readonly variants?: {
    readonly pageInfo?: { readonly hasNextPage: boolean };
    readonly nodes: readonly {
      readonly id: string;
      readonly selectedOptions?: readonly {
        readonly name: string;
        readonly value: string;
      }[];
      readonly availableForSale: boolean;
      readonly price: MoneyLike;
      readonly sellingPlanAllocations?: {
        readonly pageInfo?: { readonly hasNextPage: boolean };
        readonly nodes: readonly {
          readonly sellingPlan: {
            readonly id: string;
            readonly options?: readonly PlanOptionLike[];
          };
          readonly priceAdjustments: readonly { readonly price: MoneyLike }[];
        }[];
      } | null;
    }[];
  } | null;
}

export interface CardOffer {
  /** "Subscribe & save 15%", or null with no saving to state. */
  readonly subscribe: string | null;
  /** The same saving as a number, for wording elsewhere (home.ts). */
  readonly savingPercent: number | null;
  /** The variant to add from the grid, or null to send the shopper to the page. */
  readonly quickAddVariantId: string | null;
}

const emptyOffer = (): CardOffer => ({
  subscribe: null,
  savingPercent: null,
  quickAddVariantId: null,
});

/** One variant, so nothing to choose, and one that can be bought once. */
const canQuickAdd = (product: CardOfferLike, variants: readonly unknown[]): boolean =>
  variants.length === 1 && !product.requiresSellingPlan;

export const cardOffer = (product: CardOfferLike): CardOffer => {
  const variants = product.variants?.nodes ?? [];
  // A larger sibling may own the plan. Keep grid queries bounded and leave
  // the claim to the product page when we cannot check every sibling.
  if (product.variants?.pageInfo?.hasNextPage) {
    return emptyOffer();
  }
  const packs = variants.map((variant) => ({
    ...variant,
    selectedOptions: variant.selectedOptions ?? [],
  }));
  const shown = packs.find((variant) => variant.availableForSale);
  if (!shown) return emptyOffer();
  const quickAddVariantId = canQuickAdd(product, variants) ? shown.id : null;
  // A later allocation on a sibling can move the advertised plan to that pack.
  if (
    packs.some(
      (pack) =>
        pack.availableForSale && pack.sellingPlanAllocations?.pageInfo?.hasNextPage,
    )
  ) {
    return {
      ...emptyOffer(),
      quickAddVariantId,
    };
  }
  const allocations = plansForPack(
    purchasableAllocations(
      product.sellingPlanGroups?.nodes ?? [],
      shown.sellingPlanAllocations?.nodes ?? [],
    ),
    shown,
    packs,
  );
  const adjustments = allocations[0]?.priceAdjustments;
  // An introductory price isn't a saving on every delivery, so no claim.
  const saving =
    adjustments?.length && !isIntroductoryPlan(adjustments)
      ? subscriptionSaving(shown.price, adjustments[0]?.price)
      : null;
  return {
    subscribe: saving ? `Subscribe & save ${saving.percent}%` : null,
    savingPercent: saving?.percent ?? null,
    quickAddVariantId,
  };
};
