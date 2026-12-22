import { describe, expect, it } from "vitest";

import {
  isCompleteRange,
  DEFAULT_PACK,
  packSize,
  plansForPack,
  supplyTitle,
  planDisplayName,
  savingBadge,
  deliveryPromise,
  deliveryQuote,
  planIntervalDays,
  supplyLabel,
  supplyUnits,
  isIntroductoryPlan,
  pricePerDay,
  renewalTerms,
  savingMessage,
  subscriptionSaving,
} from "./subscribe-and-save";

const gbp = (amount: string) => ({ amount, currencyCode: "GBP" });

describe("subscribe and save", () => {
  it("saves the difference against the one-time price, to the nearest percent", () => {
    const saving = subscriptionSaving(gbp("15.95"), gbp("13.56"));
    expect(saving).toEqual({ amount: gbp("2.39"), percent: 15 });
    expect(saving && savingMessage(saving)).toBe("Save £2.39 a delivery (15%)");
  });

  it("strikes nothing through when subscribing saves nothing, or can't be compared", () => {
    expect(subscriptionSaving(gbp("15.95"), gbp("15.95"))).toBeNull();
    expect(subscriptionSaving(gbp("15.95"), gbp("16.00"))).toBeNull();
    expect(
      subscriptionSaving(gbp("15.95"), { amount: "13.56", currencyCode: "USD" }),
    ).toBeNull();
    expect(subscriptionSaving(undefined, gbp("13.56"))).toBeNull();
  });

  it("gives the price per day of a 30-day supply, to the nearest penny", () => {
    expect(pricePerDay(gbp("13.56"))).toBe("45p a day");
    expect(pricePerDay(gbp("35.99"))).toBe("£1.20 a day");
    expect(pricePerDay({ amount: "29.99", currencyCode: "USD" })).toBe("US$1.00 a day");
    expect(pricePerDay(gbp("0"))).toBeNull();
  });

  it("states the renewal terms in full", () => {
    expect(renewalTerms(gbp("13.56"), "Delivery every 30 days")).toBe(
      "Delivery every 30 days: £13.56 is charged for each delivery, automatically, until you cancel. You can skip, pause or cancel any time.",
    );
  });

  it("states both prices when the plan's price changes after the first delivery", () => {
    expect(renewalTerms(gbp("10.00"), "Delivery every 30 days", gbp("13.56"))).toBe(
      "Delivery every 30 days: £10.00 for an introductory period, then £13.56 for each delivery after that (checkout shows exactly when it changes), charged automatically until you cancel. You can skip, pause or cancel any time.",
    );
    // The same price again is no change.
    expect(renewalTerms(gbp("13.56"), "Plan", gbp("13.56"))).toContain(
      "£13.56 is charged for each delivery",
    );
  });

  it("spots a plan whose price changes after an introductory period", () => {
    expect(isIntroductoryPlan([{ price: gbp("10.00") }, { price: gbp("13.56") }])).toBe(
      true,
    );
    expect(isIntroductoryPlan([{ price: gbp("13.56") }, { price: gbp("13.56") }])).toBe(
      false,
    );
    expect(isIntroductoryPlan([{ price: gbp("13.56") }])).toBe(false);
  });

  it("reads the interval from Recharge's frequency option", () => {
    const opt = (value: string) => [
      { name: "Recharge Plan ID", value: "1" },
      { name: "Order Frequency and Unit", value },
    ];
    expect(planIntervalDays(opt("60-day"))).toBe(60);
    expect(planIntervalDays(opt("2-week"))).toBe(14);
    expect(planIntervalDays(opt("3-month"))).toBe(90);
    expect(planIntervalDays(opt("whenever"))).toBeNull();
    expect(planIntervalDays(undefined)).toBeNull();
    expect([30, 60, 90].map((d) => supplyUnits(opt(`${d}-day`)))).toEqual([1, 2, 3]);
    // Never below one, and one when the plan doesn't say.
    expect(supplyUnits(opt("2-week"))).toBe(1);
    expect(supplyUnits([])).toBe(1);
  });

  it("quotes a 90-day delivery as three supplies, saving on all three", () => {
    const quote = deliveryQuote(gbp("15.95"), {
      sellingPlan: { options: [{ name: "Order Frequency and Unit", value: "90-day" }] },
      priceAdjustments: [{ price: gbp("13.56") }],
    });
    expect(quote).toEqual({
      units: 3,
      pack: DEFAULT_PACK,
      days: 90,
      price: gbp("40.68"),
      oneTime: gbp("47.85"),
      saving: { amount: gbp("7.17"), percent: 15 },
      later: null,
    });
    expect(pricePerDay(quote.price, quote.days)).toBe("45p a day");
    expect(supplyLabel(quote.units)).toBe("90-day supply (3 × 30-day packs)");
    expect(renewalTerms(quote.price, "Plan", null, quote.units)).toContain(
      "£40.68 is charged for each delivery of a 90-day supply",
    );
  });

  it("quotes one-time as one supply with no saving", () => {
    expect(deliveryQuote(gbp("15.95"), null)).toMatchObject({
      units: 1,
      price: gbp("15.95"),
      saving: null,
    });
    expect(supplyLabel(1)).toBeNull();
  });

  it("names the free-delivery threshold from the shared constant", () => {
    expect(deliveryPromise()).toBe(
      "Free UK delivery on subscriptions, and on orders of £40 or more",
    );
  });
});

describe("pack sizes", () => {
  const opt = (value: string) => [{ name: "Order Frequency and Unit", value }];
  const plan = (days: number) => ({
    sellingPlan: {
      id: `plan-${days}`,
      name: `${days} day subscription`,
      options: opt(`${days}-day`),
    },
    priceAdjustments: [{ price: gbp("0") }],
  });
  const plans = [plan(30), plan(60), plan(90)];
  const variant = (...values: string[]) => ({
    sellingPlanAllocations: { nodes: plans },
    selectedOptions: values.map((value, i) => ({ name: `Option ${i}`, value })),
  });

  it("reads a pack from its option value, or assumes 30 days", () => {
    expect(packSize(variant("200 mg", "90 days").selectedOptions)).toEqual({
      count: 90,
      unit: "day",
    });
    expect(packSize(variant("Vanilla", "60 servings").selectedOptions)).toEqual({
      count: 60,
      unit: "serving",
    });
    expect(packSize(variant("1 serving").selectedOptions)).toEqual({
      count: 1,
      unit: "serving",
    });
    expect(packSize(variant("Berry").selectedOptions)).toEqual(DEFAULT_PACK);
    expect(packSize(undefined)).toEqual(DEFAULT_PACK);
  });

  it("ships whole packs: a 90-day pack is one unit on the 90-day plan", () => {
    expect(supplyUnits(opt("90-day"), { count: 90, unit: "day" })).toBe(1);
    expect(supplyUnits(opt("60-day"), { count: 30, unit: "serving" })).toBe(2);
  });

  it("lets the pack size set the plan", () => {
    const small = variant("200 mg", "30 days");
    const large = variant("200 mg", "90 days");
    const other = variant("375 mg", "30 days");
    const all = [small, large, other, variant("375 mg", "90 days")];
    const ids = (v: ReturnType<typeof variant>) =>
      plansForPack(plans, v, all).map((a) => a.sellingPlan.id);
    // The 90-day plan belongs to the 90-day pack.
    expect(ids(small)).toEqual(["plan-30", "plan-60"]);
    expect(ids(large)).toEqual(["plan-90"]);
    // No pack option: every plan, as 1, 2 or 3 packs.
    expect(plansForPack(plans, variant("Berry"), [variant("Berry")])).toHaveLength(3);
  });

  it("keeps a multi-pack option when the larger pack lacks that plan", () => {
    const small = variant("30 days");
    const large = {
      ...variant("90 days"),
      sellingPlanAllocations: { nodes: [plan(60)] },
    };
    expect(plansForPack(plans, small, [small, large])).toEqual(plans);
  });

  it("keeps only single packs when the range is incomplete", () => {
    const small = variant("30 days");
    expect(plansForPack(plans, small, [small], false)).toEqual([plans[0]]);
  });

  it("keeps a multi-pack option when the matching larger pack is sold out", () => {
    const small = variant("200 mg", "30 days");
    const soldOut = { ...variant("200 mg", "90 days"), availableForSale: false };
    expect(plansForPack(plans, small, [small, soldOut])).toEqual(plans);
  });

  it("offers no plan a pack can't fill in whole packs, up to three", () => {
    const one = variant("Vanilla", "1 serving");
    const ten = variant("Vanilla", "10 servings");
    const thirty = variant("Vanilla", "30 servings");
    const all = [one, ten, thirty];
    expect(plansForPack(plans, one, all)).toEqual([]);
    // Ten servings would take three packs for 30 days, but a 30-serving pack exists.
    expect(plansForPack(plans, ten, all)).toEqual([]);
    expect(plansForPack(plans, ten, [ten]).map((a) => a.sellingPlan.id)).toEqual([
      "plan-30",
    ]);
    expect(plansForPack(plans, thirty, all)).toHaveLength(3);
  });

  it("names a supply by days or servings", () => {
    expect(supplyTitle(3)).toBe("90-day supply");
    expect(supplyTitle(2, { count: 30, unit: "serving" })).toBe("60 servings");
    expect(supplyLabel(2, { count: 30, unit: "serving" })).toBe(
      "60 servings (2 × 30-serving packs)",
    );
    expect(pricePerDay(gbp("33.00"), 30, "serving")).toBe("£1.10 a serving");
    expect(
      renewalTerms(gbp("40.00"), "Plan", null, 1, { count: 90, unit: "day" }),
    ).toContain("£40.00 is charged for each delivery,");
    expect(
      renewalTerms(gbp("40.00"), "Plan", null, 2, { count: 30, unit: "serving" }),
    ).toContain("each delivery of 60 servings");
  });
});

describe("planDisplayName", () => {
  it("names a plan by its interval, from Recharge's options", () => {
    expect(
      planDisplayName({
        name: "60 day subscription with 15% discount",
        options: [{ name: "Order Frequency and Unit", value: "60-day" }],
      }),
    ).toBe("Subscribe, every 60 days");
  });

  it.each([
    ["1-month", "month"],
    ["3 months", "3 months"],
  ])("preserves calendar billing for %s", (value, label) => {
    expect(
      planDisplayName({
        name: "Plan",
        options: [{ name: "Order Frequency and Unit", value }],
      }),
    ).toBe(`Subscribe, every ${label}`);
  });

  it("keeps the plan's own name when the interval can't be read", () => {
    expect(planDisplayName({ name: "Delivery every month", options: [] })).toBe(
      "Delivery every month",
    );
    expect(planDisplayName({ name: "Monthly" })).toBe("Monthly");
  });
});

describe("savingBadge", () => {
  it("states the percentage only", () => {
    expect(
      savingBadge({ amount: { amount: "3.75", currencyCode: "GBP" }, percent: 15 }),
    ).toBe("Save 15%");
  });
});

describe("isCompleteRange", () => {
  const range = (more: boolean, plans: boolean, availableForSale = true) => ({
    pageInfo: { hasNextPage: more },
    nodes: [
      { availableForSale, sellingPlanAllocations: { pageInfo: { hasNextPage: plans } } },
    ],
  });

  it("needs every variant, and every plan on the ones in stock", () => {
    expect(isCompleteRange(range(false, false))).toBe(true);
    expect(isCompleteRange(range(true, false))).toBe(false);
    expect(isCompleteRange(range(false, true))).toBe(false);
    expect(isCompleteRange(range(false, true, false))).toBe(true);
  });
});
