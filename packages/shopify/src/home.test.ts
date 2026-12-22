import { describe, expect, it } from "vitest";

import { homeBenefits, homeSubheading } from "./home";

describe("home words", () => {
  it("states the saving only when a plan gives one", () => {
    expect(homeSubheading(15)).toContain("save 15% on selected subscriptions");
    expect(homeSubheading(null)).not.toMatch(/%/);
    expect(homeBenefits(15)[0]).toBe("Save 15% on selected subscriptions");
    for (const saving of [null, 0, -1])
      expect(homeBenefits(saving).join(" ")).not.toMatch(/save/i);
  });

  it("names the free-delivery threshold without pence", () => {
    expect(homeBenefits(15)[1]).toMatch(/orders of £\d+ or more$/);
  });
});
