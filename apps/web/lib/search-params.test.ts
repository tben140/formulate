import { describe, expect, it } from "vitest";

import { toSearchParams } from "./search-params";

describe("toSearchParams", () => {
  it("keeps repeated keys, in order", () => {
    const params = toSearchParams({
      "filter.v.option.flavour": ["Vanilla", "Citrus"],
      q: "magnesium",
    });
    expect(params.getAll("filter.v.option.flavour")).toEqual(["Vanilla", "Citrus"]);
    expect(params.toString()).toBe(
      "filter.v.option.flavour=Vanilla&filter.v.option.flavour=Citrus&q=magnesium",
    );
  });

  it("drops undefined values rather than writing 'undefined'", () => {
    expect(toSearchParams({ q: undefined, page: "2" }).toString()).toBe("page=2");
  });
});
