import { describe, expect, it } from "vitest";

import { cardOffer } from "./card-offer";

const gbp = (amount: string) => ({ amount, currencyCode: "GBP" });
const variant = (
  id: string,
  price: string,
  plans: string[][] = [],
  availableForSale = true,
) => ({
  id,
  availableForSale,
  price: gbp(price),
  sellingPlanAllocations: {
    nodes: plans.map((prices, index) => ({
      sellingPlan: { id: `plan-${index}` },
      priceAdjustments: prices.map((p) => ({ price: gbp(p) })),
    })),
  },
});

/** Recharge owns plan-0 and plan-1; anything else is orphaned. */
const owned = {
  sellingPlanGroups: {
    nodes: [
      {
        appName: "294517",
        sellingPlans: { nodes: [{ id: "plan-0" }, { id: "plan-1" }] },
      },
    ],
  },
};

describe("cardOffer", () => {
  it("leaves incomplete and sold-out ranges without a purchase claim", () => {
    const item = variant("a", "20.00", [["17.00"]]);
    for (const variants of [
      { nodes: [item], pageInfo: { hasNextPage: true } },
      { nodes: [{ ...item, availableForSale: false }] },
    ]) {
      expect(cardOffer({ ...owned, variants })).toEqual({
        subscribe: null,
        savingPercent: null,
        quickAddVariantId: null,
      });
    }
  });

  it("offers no quick add for a product sold only by subscription", () => {
    const variants = { nodes: [variant("a", "20.00", [["17.00"]])] };
    expect(cardOffer({ ...owned, variants }).quickAddVariantId).toBe("a");
    expect(cardOffer({ ...owned, variants, requiresSellingPlan: true })).toMatchObject({
      savingPercent: 15,
      quickAddVariantId: null,
    });
  });

  it("skips a discounted plan reserved for a larger pack", () => {
    const pack = (days: number) => [{ name: "Size", value: days + " days" }];
    const small = {
      ...variant("a", "20.00"),
      selectedOptions: pack(30),
      sellingPlanAllocations: {
        nodes: [90, 30].map((days, index) => ({
          sellingPlan: {
            id: "plan-" + index,
            options: [{ name: "Frequency", value: days + " days" }],
          },
          priceAdjustments: [{ price: gbp(index === 0 ? "15.00" : "18.00") }],
        })),
      },
    };
    const large = { ...variant("b", "50.00", [["40.00"]]), selectedOptions: pack(90) };
    expect(
      cardOffer({ ...owned, variants: { nodes: [small, large] } }).savingPercent,
    ).toBe(10);
  });

  it("withholds savings for partial allocations without disabling one-time quick add", () => {
    const first = variant("small", "20.00", [["15.00"]]);
    const partial = {
      ...first,
      sellingPlanAllocations: {
        ...first.sellingPlanAllocations,
        pageInfo: { hasNextPage: true },
      },
    };
    expect(cardOffer({ ...owned, variants: { nodes: [partial] } })).toEqual({
      subscribe: null,
      savingPercent: null,
      quickAddVariantId: "small",
    });
    expect(
      cardOffer({ ...owned, variants: { nodes: [first, { ...partial, id: "large" }] } })
        .savingPercent,
    ).toBeNull();
  });

  it("states the first variant's subscription saving", () => {
    expect(
      cardOffer({ ...owned, variants: { nodes: [variant("a", "15.95", [["13.56"]])] } }),
    ).toEqual({
      subscribe: "Subscribe & save 15%",
      savingPercent: 15,
      quickAddVariantId: "a",
    });
  });

  it("makes no claim for an introductory price, or with no plan", () => {
    expect(
      cardOffer({
        ...owned,
        variants: { nodes: [variant("a", "20.00", [["10.00", "18.00"]])] },
      }).subscribe,
    ).toBeNull();
    expect(
      cardOffer({ ...owned, variants: { nodes: [variant("a", "20.00")] } }).subscribe,
    ).toBeNull();
  });

  it("ignores a plan no app owns", () => {
    expect(
      cardOffer({
        sellingPlanGroups: {
          nodes: [{ appName: null, sellingPlans: { nodes: [{ id: "plan-0" }] } }],
        },
        variants: { nodes: [variant("a", "15.95", [["13.56"]])] },
      }).subscribe,
    ).toBeNull();
  });

  it("states the saving of the first variant in stock", () => {
    expect(
      cardOffer({
        ...owned,
        variants: {
          nodes: [
            variant("a", "20.00", [["19.00"]], false),
            variant("b", "20.00", [["17.00"]]),
          ],
        },
      }).subscribe,
    ).toBe("Subscribe & save 15%");
  });

  it("quick-adds only a single variant that's in stock", () => {
    expect(
      cardOffer({
        ...owned,
        variants: { nodes: [variant("a", "1.00"), variant("b", "1.00")] },
      }).quickAddVariantId,
    ).toBeNull();
    expect(
      cardOffer({ ...owned, variants: { nodes: [variant("a", "1.00", [], false)] } })
        .quickAddVariantId,
    ).toBeNull();
    expect(cardOffer({})).toEqual({
      subscribe: null,
      savingPercent: null,
      quickAddVariantId: null,
    });
  });
});
