import { describe, expect, it } from "vitest";

import {
  availablePresets,
  blendAttributes,
  blendCodes,
  blendState,
  checkBlend,
  isBlendProduct,
  maxBlendSize,
  toBlendIngredients,
  variantForBlend,
  type BlendIngredientNode,
} from "./blend";

const v = (value: string) => ({ value });
const node = (code: string, name: string, sort: number): BlendIngredientNode => ({
  handle: code,
  code: v(code),
  name: v(name),
  amount: v("1 mg"),
  claim: v("A claim."),
  sort: v(String(sort)),
  vegan: v("true"),
});

const range = toBlendIngredients([
  node("mg", "Magnesium (glycinate)", 30),
  node("d3", "Vitamin D3 (from lichen)", 10),
  node("k2", "Vitamin K2 (MK-7)", 20),
  { handle: "broken", name: v("No code") },
  null,
]);

const sizes = [2, 3, 4].map((n) => ({ id: `v${n}`, blendSize: v(String(n)) }));

it("requires an available size and every advertised vegan flag", () => {
  expect(availablePresets(range, 4, [2, 4])).toEqual([]);
  const vegan = toBlendIngredients(
    ["d3", "dha", "b12", "i"].map((code, i) => node(code, code, i)),
  );
  expect(availablePresets(vegan, 4, [4])).toHaveLength(1);
  expect(
    availablePresets(
      vegan.map((item) => ({ ...item, vegan: item.code !== "dha" })),
      4,
      [4],
    ),
  ).toEqual([]);
});

describe("toBlendIngredients", () => {
  it("keeps complete entries in the merchant's order, with short names", () => {
    expect(range.map((i) => i.code)).toEqual(["d3", "k2", "mg"]);
    expect(range[0]?.shortName).toBe("Vitamin D3");
    expect(range[0]?.vegan).toBe(true);
  });

  it("keeps one entry per code, so an ingredient can't count twice", () => {
    const doubled = toBlendIngredients([
      node("d3", "Vitamin D3 (from lichen)", 10),
      node("d3", "Vitamin D3 (again)", 20),
      node("mg", "Magnesium (glycinate)", 30),
    ]);
    expect(doubled.map((i) => i.name)).toEqual([
      "Vitamin D3 (from lichen)",
      "Magnesium (glycinate)",
    ]);
    expect(checkBlend(["d3", "mg"], doubled, 2)).toEqual({
      ok: true,
      codes: ["d3", "mg"],
    });
  });
});

describe("pack sizes", () => {
  it("finds the variant for a count, and the largest size", () => {
    expect(variantForBlend(sizes, 3)?.id).toBe("v3");
    expect(variantForBlend(sizes, 5)).toBeUndefined();
    expect(maxBlendSize(sizes)).toBe(4);
    expect(isBlendProduct({ variants: { nodes: sizes } })).toBe(true);
    expect(isBlendProduct({ variants: { nodes: [{ blendSize: null }] } })).toBe(false);
  });
});

describe("checkBlend", () => {
  it("accepts a blend that fits the pack, in the range's order", () => {
    expect(checkBlend(["mg", "d3"], range, 2)).toEqual({ ok: true, codes: ["d3", "mg"] });
  });

  it("refuses repeats, unknown codes and the wrong count", () => {
    expect(checkBlend(["d3", "d3"], range, 2).ok).toBe(false);
    expect(checkBlend(["d3", "zz"], range, 2).ok).toBe(false);
    expect(checkBlend(["d3", "k2", "mg"], range, 2).ok).toBe(false);
    expect(checkBlend(["d3", "k2"], range, null).ok).toBe(false);
  });
});

describe("attributes", () => {
  it("writes the codes and the readable label", () => {
    expect(blendAttributes(["d3", "k2", "mg"], range)).toEqual([
      { key: "_blend", value: "d3,k2,mg" },
      { key: "Blend", value: "Vitamin D3 + Vitamin K2 + Magnesium" },
    ]);
  });

  it("reads the codes back, ignoring anything malformed", () => {
    expect(blendCodes([{ key: "_blend", value: "d3, k2,BAD!,mg" }])).toEqual([
      "d3",
      "k2",
      "mg",
    ]);
    expect(blendCodes([])).toEqual([]);
  });

  it("offers only presets the range can make", () => {
    expect(availablePresets(range).map((p) => p.name)).toEqual(["Bones"]);
    expect(availablePresets(range, 1)).toEqual([]);
  });
});

describe("blendState", () => {
  const variants = [{ blendSize: "2" }, { blendSize: "3" }, { blendSize: "5" }].map(
    (v) => ({
      blendSize: { value: v.blendSize },
    }),
  );

  it("prices the smallest pack until enough are picked, then the picked size", () => {
    expect(blendState(variants, 0)).toMatchObject({
      isBlend: true,
      max: 5,
      ready: false,
      variant: variants[0],
      prompt: "Choose 2 to 5 ingredients",
    });
    expect(blendState(variants, 3)).toMatchObject({
      ready: true,
      variant: variants[1],
      prompt: null,
    });
    // 4 isn't a size on offer.
    expect(blendState(variants, 4)).toMatchObject({ ready: false, variant: undefined });
  });

  it("is nothing for a product that isn't a pack", () => {
    expect(blendState([{ blendSize: null }], 0)).toEqual({
      isBlend: false,
      max: 0,
      ready: false,
      variant: undefined,
      prompt: null,
    });
  });
});
