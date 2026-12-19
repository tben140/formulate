import { afterEach, describe, expect, it } from "vitest";

import { CONSENT_COOKIE, parseConsent, readConsent, writeConsent } from "./consent";

const clearCookies = () => {
  for (const pair of document.cookie.split("; ")) {
    const name = pair.split("=")[0];
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
};

afterEach(clearCookies);

describe("parseConsent", () => {
  it("keeps the two real choices", () => {
    expect(parseConsent("granted")).toBe("granted");
    expect(parseConsent("denied")).toBe("denied");
  });

  it("treats anything else as not yet asked, never as granted", () => {
    for (const value of [undefined, "", "yes", "GRANTED", "granted;"]) {
      expect(parseConsent(value)).toBe("unset");
    }
  });
});

describe("readConsent and writeConsent", () => {
  it("is unset before the shopper chooses", () => {
    expect(readConsent()).toBe("unset");
  });

  it("reads back what was written", () => {
    writeConsent("granted");
    expect(readConsent()).toBe("granted");
    writeConsent("denied");
    expect(readConsent()).toBe("denied");
  });

  it("isn't fooled by a cookie whose name only starts the same", () => {
    document.cookie = `${CONSENT_COOKIE}_old=granted; Path=/`;
    expect(readConsent()).toBe("unset");
  });
});
