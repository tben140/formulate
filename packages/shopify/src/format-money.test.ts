import { describe, expect, it } from "vitest";

import { formatMoney } from "./format-money";

describe("formatMoney", () => {
  it("formats pounds the way a UK shopper reads them", () => {
    expect(formatMoney({ amount: "24.95", currencyCode: "GBP" })).toBe("£24.95");
    expect(formatMoney({ amount: "1250", currencyCode: "GBP" })).toBe("£1,250.00");
    expect(formatMoney({ amount: "0", currencyCode: "GBP" })).toBe("£0.00");
  });

  it("uses the currency Shopify sends, not an assumed one", () => {
    expect(formatMoney({ amount: "24.95", currencyCode: "EUR" })).toBe("€24.95");
  });

  it("shows an unparseable amount as it came rather than NaN", () => {
    expect(formatMoney({ amount: "n/a", currencyCode: "GBP" })).toBe("n/a GBP");
  });
});
