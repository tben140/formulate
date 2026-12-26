import { scrubBreadcrumb } from "@formulate/analytics";
import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";

import { scrubEvent, sentryOptions } from "./sentry";

/**
 * ⚠️ What leaves the shop in an error report. Shopify's sign-in callback puts
 * an authorisation code in the query, and search pages put what the shopper
 * typed there: none of it may reach Sentry.
 */
describe("⚠️ error reports carry no private data", () => {
  it("masks an order's id wherever the page address appears", () => {
    const path = "/account/orders/6500000000001";
    const event = scrubEvent({
      type: undefined,
      transaction: path,
      request: { url: `https://shop.test${path}` },
      contexts: { nextjs: { request_path: path } },
    } as ErrorEvent);
    expect(event.request?.url).toBe("https://shop.test/account/orders/[id]");
    expect(JSON.stringify(event)).not.toContain("6500000000001");
    expect(JSON.stringify(scrubBreadcrumb({ data: { to: path } }))).not.toContain(
      "6500000000001",
    );
  });

  it("drops console breadcrumbs, which can carry an email address", () => {
    const { beforeBreadcrumb } = sentryOptions;
    expect(beforeBreadcrumb({ category: "console" })).toBeNull();
    expect(beforeBreadcrumb({ category: "navigation", data: { to: "/a?b" } })).toEqual({
      category: "navigation",
      data: { to: "/a" },
    });
  });

  it("strips the request, the Next.js path, stack frames and the user", () => {
    const event = scrubEvent({
      type: undefined,
      request: {
        url: "https://shop.test/account/callback?code=secret",
        query_string: "code=secret",
        cookies: { session: "s" },
        headers: { authorization: "Bearer t" },
        data: { email: "a@b.test" },
      },
      contexts: { nextjs: { request_path: "/account/callback?code=secret" } },
      exception: {
        values: [
          {
            stacktrace: {
              frames: [
                {
                  filename: "/search?q=private",
                  abs_path: "https://shop.test/search?q=private",
                },
                { function: "noFile" },
              ],
            },
          },
          {},
        ],
      },
      user: { email: "a@b.test" },
    } as ErrorEvent);

    expect(event.request).toEqual({ url: "https://shop.test/account/callback" });
    expect(event.contexts?.nextjs).toEqual({ request_path: "/account/callback" });
    expect(event.exception?.values?.[0]?.stacktrace?.frames).toEqual([
      { filename: "/search", abs_path: "https://shop.test/search" },
      { function: "noFile" },
    ]);
    expect(event.user).toBeUndefined();
    expect(JSON.stringify(event)).not.toMatch(/secret|private|a@b\.test|Bearer/);
  });

  it("leaves an event with nothing to strip as it is", () => {
    expect(scrubEvent({ type: undefined, message: "boom" } as ErrorEvent)).toEqual({
      type: undefined,
      message: "boom",
    });
  });

  it("strips the URLs in a breadcrumb, and nothing else", () => {
    expect(
      scrubBreadcrumb({
        data: {
          url: "/search?q=x",
          from: "/a?b=c",
          to: "/d#e",
          method: "GET",
          status: 200,
        },
      }),
    ).toEqual({
      data: { url: "/search", from: "/a", to: "/d", method: "GET", status: 200 },
    });
    expect(
      scrubBreadcrumb({ message: "no data" } as { data?: Record<string, unknown> }),
    ).toEqual({ message: "no data" });
  });
});
