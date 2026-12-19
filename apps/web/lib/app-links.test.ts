import { APP_IDENTIFIERS, APP_LINK_PATHS } from "@formulate/shopify";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appleAppSiteAssociation, assetLinks } from "./app-links";

const FINGERPRINT = Array.from({ length: 32 }, (_, i) =>
  i.toString(16).padStart(2, "0").toUpperCase(),
).join(":");

afterEach(() => vi.unstubAllEnvs());

describe("appleAppSiteAssociation", () => {
  it("is a 404 until the Team ID is set, never a placeholder file", () => {
    vi.stubEnv("APPLE_TEAM_ID", "");
    expect(appleAppSiteAssociation().status).toBe(404);
  });

  it("is a 404 for a malformed Team ID", () => {
    vi.stubEnv("APPLE_TEAM_ID", "abc");
    expect(appleAppSiteAssociation().status).toBe(404);
  });

  it("claims exactly the paths the app can show", async () => {
    vi.stubEnv("APPLE_TEAM_ID", " ABCDE12345 ");
    const response = appleAppSiteAssociation();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    const body = await response.json();
    const [detail] = body.applinks.details;
    expect(detail.appIDs).toEqual([`ABCDE12345.${APP_IDENTIFIERS.ios}`]);
    expect(detail.components).toEqual(APP_LINK_PATHS.map((path) => ({ "/": path })));
  });
});

describe("assetLinks", () => {
  it("is a 404 with no usable fingerprint", () => {
    vi.stubEnv("ANDROID_CERT_SHA256", "not-a-fingerprint");
    expect(assetLinks().status).toBe(404);
  });

  it("keeps valid fingerprints, uppercased, and drops the rest", async () => {
    vi.stubEnv("ANDROID_CERT_SHA256", `${FINGERPRINT.toLowerCase()}, junk`);
    const [statement] = await assetLinks().json();
    expect(statement.target.package_name).toBe(APP_IDENTIFIERS.android);
    expect(statement.target.sha256_cert_fingerprints).toEqual([FINGERPRINT]);
  });
});
