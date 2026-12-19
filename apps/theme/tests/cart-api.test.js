import { afterEach, describe, expect, it, vi } from "vitest";

import { routineCartLines } from "@theme/routine-quiz-core";
import { addItem, addItems, CartRefusal, changeItem } from "@theme/cart-api";

/** @param {number} status @param {unknown} body */
const respond = (status, body) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      typeof body === "string"
        ? new Response(body, { status })
        : new Response(JSON.stringify(body), { status }),
    ),
  );

const sent = () => {
  const [url, init] = /** @type {any} */ (vi.mocked(fetch).mock.calls[0]);
  return { url, body: JSON.parse(init.body) };
};

afterEach(() => vi.unstubAllGlobals());

describe("addItem", () => {
  it("asks for the drawer's rendered section with every change", async () => {
    respond(200, { sections: { "cart-drawer": "<div></div>" } });
    const result = await addItem("12", 2, "501");
    expect(sent()).toEqual({
      url: "/cart/add.js",
      body: {
        items: [{ id: "12", quantity: 2, selling_plan: "501" }],
        sections: "cart-drawer",
      },
    });
    expect(result.sections?.["cart-drawer"]).toBe("<div></div>");
  });

  it("leaves selling_plan out for a one-time purchase (Shopify rejects it empty)", async () => {
    respond(200, {});
    await addItem("12", 1, "");
    expect(sent().body.items[0]).not.toHaveProperty("selling_plan");
  });

  it("turns Shopify's refusal into a CartRefusal with its shopper-facing reason", async () => {
    respond(422, {
      status: 422,
      message: "422",
      description: "All 3 Creatine are in your cart.",
    });
    const error = await addItem("12", 1).catch((e) => e);
    expect(error).toBeInstanceOf(CartRefusal);
    expect(error.message).toBe("All 3 Creatine are in your cart.");
  });

  it("gives an empty reason when a failed response isn't JSON (a proxy's error page)", async () => {
    respond(502, "<html>Bad gateway</html>");
    const error = await addItem("12", 1).catch((e) => e);
    expect(error).toBeInstanceOf(CartRefusal);
    expect(error.message).toBe("");
  });

  it("lets a network failure through as itself, not as a refusal", async () => {
    const networkError = new TypeError("Failed to fetch");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(networkError)),
    );
    await expect(addItem("12", 1)).rejects.toBe(networkError);
  });
});

describe("changeItem", () => {
  it("changes a line by its key, and zero removes it", async () => {
    respond(200, {});
    await changeItem("12:abc", 0);
    expect(sent()).toEqual({
      url: "/cart/change.js",
      body: { id: "12:abc", quantity: 0, sections: "cart-drawer" },
    });
  });
});

describe("addItems", () => {
  it("keeps matching renewals together and one-time items separate", async () => {
    respond(200, {});
    await addItems(
      routineCartLines(
        [
          { variantId: "1", sellingPlanId: "11", planDays: 30, title: "A" },
          { variantId: "2", sellingPlanId: "22", planDays: 30, title: "B" },
          { variantId: "3", sellingPlanId: null, title: "C" },
        ],
        "shared",
      ),
    );
    const properties = { _routine: "shared", Routine: "A + B" };
    expect(sent().body.items).toEqual([
      { id: "1", quantity: 1, selling_plan: "11", properties },
      { id: "2", quantity: 1, selling_plan: "22", properties },
      { id: "3", quantity: 1 },
    ]);
  });
});
