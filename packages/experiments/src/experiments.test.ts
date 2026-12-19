import { describe, expect, it } from "vitest";

import { EXPERIMENTS } from "./experiments";

/**
 * Experiment definitions are data the warehouse joins on (ADR 0013), so a
 * duplicate key or variant would silently merge two arms.
 */
describe("EXPERIMENTS", () => {
  const definitions = Object.values(EXPERIMENTS);

  it("gives every experiment its own key", () => {
    const keys = definitions.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("gives every experiment at least two distinct variants", () => {
    for (const { variants } of definitions) {
      expect(variants.length).toBeGreaterThanOrEqual(2);
      expect(new Set(variants).size).toBe(variants.length);
    }
  });
});
