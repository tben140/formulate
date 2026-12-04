import { afterEach, describe, expect, it } from "vitest";

import { clearAnalyticsId, readAnalyticsId, writeAnalyticsId } from "./analytics-id";

const ID = "0192f0c4-7d3a-7b8e-9a1c-2f4e6d8b0a13";

afterEach(clearAnalyticsId);

describe("analytics id cookie", () => {
  it("is null until written", () => {
    expect(readAnalyticsId()).toBeNull();
  });

  it("round-trips, and is gone after clearing (consent withdrawn)", () => {
    writeAnalyticsId(ID);
    expect(readAnalyticsId()).toBe(ID);
    clearAnalyticsId();
    expect(readAnalyticsId()).toBeNull();
  });
});
