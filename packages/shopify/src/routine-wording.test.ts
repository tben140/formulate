import { describe, expect, it } from "vitest";

import {
  routineSelection,
  toggled,
  type Routine,
  type RoutineItem,
  type RoutineProduct,
} from "./routine-quiz";
import { forYourGoals, itemPeriod, perMonth, totalPeriod } from "./routine-wording";

const product = (
  id: string,
  overrides: Partial<RoutineProduct> = {},
): RoutineProduct => ({
  id,
  handle: id,
  title: id,
  available: true,
  suits: [],
  format: null,
  variantId: `${id}-v`,
  sellingPlanId: `${id}-plan`,
  deliveryDays: 30,
  monthlyPrice: 10.1,
  currencyCode: "GBP",
  image: null,
  ...overrides,
});

const item = (p: RoutineProduct, forGoals: string[] = ["focus"]): RoutineItem => ({
  product: p,
  forGoals,
});

const routine = (...items: RoutineItem[]): Routine => ({
  items,
  monthlyTotal: 0,
  leftOutForBudget: 0,
});

describe("routineSelection", () => {
  it("adds up only the ticked products, to the penny", () => {
    const r = routine(
      item(product("a")),
      item(product("b", { monthlyPrice: 0.2 })),
      item(product("c")),
    );
    const selection = routineSelection(r, new Set(["a", "b"]));
    expect(selection.chosen.map((i) => i.product.id)).toEqual(["a", "b"]);
    expect(selection.total).toBe(10.3);
    expect(selection.currencyCode).toBe("GBP");
  });

  it("names the period from the ticked plans", () => {
    const monthly = routine(item(product("a")), item(product("b")));
    expect(totalPeriod(routineSelection(monthly, new Set(["a", "b"])))).toBe(
      "a month, delivered every month",
    );
    const mixed = routine(item(product("a")), item(product("b", { deliveryDays: 60 })));
    expect(totalPeriod(routineSelection(mixed, new Set(["a", "b"])))).toBe(
      "a month, on each product's delivery rhythm",
    );
    expect(totalPeriod(routineSelection(mixed, new Set(["b"])))).toBe(perMonth(60));
    const oneOff = routine(
      item(product("a", { sellingPlanId: null, deliveryDays: null })),
    );
    const selection = routineSelection(oneOff, new Set(["a"]));
    expect(selection.allSubscriptions).toBe(false);
    expect(totalPeriod(selection)).toBe("in total");
  });

  it("copes with an empty routine", () => {
    expect(routineSelection(routine(), new Set())).toMatchObject({
      chosen: [],
      total: 0,
      currencyCode: "GBP",
    });
  });
});

describe("toggled", () => {
  it("ticks and unticks without changing the original", () => {
    const ticked = new Set(["a"]);
    expect([...toggled(ticked, "b")]).toEqual(["a", "b"]);
    expect([...toggled(ticked, "a")]).toEqual([]);
    expect([...ticked]).toEqual(["a"]);
  });
});

describe("wording", () => {
  it("says a plan's rhythm, or one-off", () => {
    expect(itemPeriod(item(product("a")))).toBe("a month");
    expect(itemPeriod(item(product("a", { sellingPlanId: null })))).toBe("one-off");
    expect(perMonth(null)).toBe("a month");
  });

  it("says which goals a product is for, in the merchant's words", () => {
    const goals = [
      { key: "focus", label: "Focus", products: [] },
      { key: "energy", label: "Energy", products: [] },
    ];
    expect(forYourGoals(item(product("a")), goals)).toBe("For your focus goal");
    expect(forYourGoals(item(product("a"), ["focus", "energy"]), goals)).toBe(
      "For your focus and energy goals",
    );
    expect(forYourGoals(item(product("a"), ["sleep"]), goals)).toBe(
      "For your sleep goal",
    );
  });
});
