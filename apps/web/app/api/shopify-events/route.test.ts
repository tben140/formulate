import { createHmac } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";

const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidateTag }));

const { POST } = await import("./route");

const SECRET = "s3cret";

const deliver = (payload: object, secret = SECRET) => {
  const body = JSON.stringify(payload);
  return POST(
    new Request("https://example.test/api/shopify-events", {
      method: "POST",
      body,
      headers: {
        "shopify-hmac-sha256": createHmac("sha256", secret).update(body).digest("base64"),
      },
    }),
  );
};

const cleared = () => revalidateTag.mock.calls.map(([tag]) => tag as string);

beforeEach(() => {
  vi.stubEnv("SHOPIFY_APP_CLIENT_SECRET", SECRET);
  revalidateTag.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("clears a changed product's pages", async () => {
  const response = await deliver({
    topic: "Product",
    action: "update",
    data: { product: { handle: "creatine" } },
  });
  expect(response.status).toBe(200);
  expect(cleared()).toContain("product:creatine");
});

it.each([
  ["errors", { errors: [{ message: "timed out" }] }],
  ["a null product", { data: { product: null } }],
])("clears the shared pages and asks for a retry on %s", async (_name, rest) => {
  const response = await deliver({ topic: "Product", action: "update", ...rest });
  expect(response.status).toBe(503);
  expect(cleared()).toEqual(["menus", "products", "collections", "sitemap"]);
});

it("⚠️ clears nothing for a delivery Shopify didn't sign", async () => {
  const response = await deliver({ topic: "Product", action: "delete" }, "other");
  expect(response.status).toBe(401);
  expect(cleared()).toEqual([]);
});
