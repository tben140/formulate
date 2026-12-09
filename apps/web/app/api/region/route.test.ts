import { describe, expect, it } from "vitest";

import { GET } from "./route";

const region = (headers: Record<string, string> = {}) =>
  GET(new Request("https://www.example.co.uk/api/region", { headers }));

describe("/api/region", () => {
  it("gives Vercel's country, and is never cached", async () => {
    const response = region({ "x-vercel-ip-country": "US" });

    expect(await response.json()).toEqual({ country: "US" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("gives null off Vercel, or for anything that isn't a country code", async () => {
    expect(await region().json()).toEqual({ country: null });
    for (const value of ["us", "USA", "U1", ""]) {
      expect(await region({ "x-vercel-ip-country": value }).json()).toEqual({
        country: null,
      });
    }
  });
});
