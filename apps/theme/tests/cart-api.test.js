import { afterEach, describe, expect, it, vi } from "vitest";

import { addGift, addItem, CartRefusal, changeItem, readCart } from "@theme/cart-api";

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

describe("readCart", () => {
  it("gives the drawer, or null when it didn't render", async () => {
    respond(200, { "cart-drawer": "<div></div>" });
    expect(await readCart()).toEqual({ sections: { "cart-drawer": "<div></div>" } });
    respond(200, { "cart-drawer": null });
    expect(await readCart()).toBeNull();
    respond(500, "");
    expect(await readCart()).toBeNull();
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

describe("addGift", () => {
  const PRODUCT = { key: "12:a", variant_id: 12 };
  const GIFT = {
    key: "99:b",
    variant_id: 99,
    parent_relationship: { parent_key: "12:a" },
  };

  /**
   * Answers each request in turn: a body for a 200, or a function to run.
   * @param {...(object | (() => Response))} replies
   */
  const answer = (...replies) => {
    const mock = vi.fn(async (/** @type {string} */ _url) => {
      const reply = replies.shift();
      return typeof reply === "function" ? reply() : new Response(JSON.stringify(reply));
    });
    vi.stubGlobal("fetch", mock);
    return () => mock.mock.calls.map(([url]) => url);
  };

  /** The line and quantity in the last request. */
  const removed = () => {
    const [, init] = /** @type {any} */ (vi.mocked(fetch).mock.calls.at(-1));
    const { id, quantity } = JSON.parse(init.body);
    return { id, quantity };
  };

  it("nests the gift under the line the product went into", async () => {
    answer({ items: [PRODUCT] }, { items: [{ ...GIFT, final_line_price: 0 }] });
    expect((await addGift("12", "", "99")).status).toBe("none");
    const [, init] = /** @type {any} */ (vi.mocked(fetch).mock.calls[1]);
    expect(JSON.parse(init.body).items).toEqual([
      { id: "99", quantity: 1, parent_line_key: "12:a" },
    ]);
  });

  it("adds nothing when the line has its gift already", async () => {
    const urls = answer({ items: [PRODUCT, { ...GIFT, final_line_price: 0 }] });
    expect(await addGift("12", "", "99")).toEqual({ status: "none" });
    expect(urls()).toEqual(["/cart.js"]);
  });

  it("⚠️ takes off a gift the shopper would pay for", async () => {
    const urls = answer(
      { items: [PRODUCT] },
      { items: [{ ...GIFT, final_line_price: 800 }] },
      { sections: { "cart-drawer": "<p>without</p>" } },
    );
    const outcome = await addGift("12", "", "99");
    expect(outcome.status).toBe("rejected");
    expect(outcome.cart?.sections?.["cart-drawer"]).toBe("<p>without</p>");
    expect(urls().at(-1)).toBe("/cart/change.js");
    expect(removed()).toEqual({ id: GIFT.key, quantity: 0 });
  });

  it("⚠️ takes off a charged gift the line already had", async () => {
    const urls = answer(
      { items: [PRODUCT, { ...GIFT, final_line_price: 800 }] },
      { sections: { "cart-drawer": "<p>without</p>" } },
    );
    expect((await addGift("12", "", "99")).status).toBe("rejected");
    expect(urls()).toEqual(["/cart.js", "/cart/change.js"]);
    expect(removed()).toEqual({ id: GIFT.key, quantity: 0 });
  });

  it("⚠️ isn't sure when Shopify refuses to take a charged gift off", async () => {
    answer(
      { items: [PRODUCT] },
      { items: [{ ...GIFT, final_line_price: 800 }] },
      () => new Response(JSON.stringify({ description: "No" }), { status: 422 }),
      { "cart-drawer": "<p>still there</p>" },
    );
    expect(await addGift("12", "", "99")).toEqual({
      status: "unconfirmed",
      cart: { sections: { "cart-drawer": "<p>still there</p>" } },
    });
  });

  it("⚠️ isn't sure without the gift's line and its price", async () => {
    const drawer = { "cart-drawer": "<p>now</p>" };
    const unsure = { status: "unconfirmed", cart: { sections: drawer } };
    // Added, but the answer doesn't list it; then listed with no price.
    answer({ items: [PRODUCT] }, { items: [] }, drawer);
    expect(await addGift("12", "", "99")).toEqual(unsure);
    answer({ items: [PRODUCT] }, { items: [GIFT] }, drawer);
    expect(await addGift("12", "", "99")).toEqual(unsure);
    // In the cart already, with no price.
    answer({ items: [PRODUCT, GIFT] }, drawer);
    expect(await addGift("12", "", "99")).toEqual(unsure);
  });

  it("says rejected when Shopify refuses it", async () => {
    answer(
      { items: [PRODUCT] },
      () => new Response(JSON.stringify({ description: "Sold out" }), { status: 422 }),
    );
    expect(await addGift("12", "", "99")).toEqual({ status: "rejected" });
  });

  it("isn't sure when the cart can't be read before the gift", async () => {
    answer(() => new Response("", { status: 503 }), { "cart-drawer": "<p>now</p>" });
    expect(await addGift("12", "", "99")).toEqual({
      status: "unconfirmed",
      cart: { sections: { "cart-drawer": "<p>now</p>" } },
    });
  });

  it("says rejected when the product's line is gone", async () => {
    answer({ items: [] });
    expect(await addGift("12", "", "99")).toEqual({ status: "rejected" });
  });

  it("reads the cart again when it can't tell", async () => {
    const urls = answer(
      { items: [PRODUCT] },
      () => {
        throw new TypeError("Failed to fetch");
      },
      { "cart-drawer": "<p>now</p>" },
    );
    expect(await addGift("12", "", "99")).toEqual({
      status: "unconfirmed",
      cart: { sections: { "cart-drawer": "<p>now</p>" } },
    });
    expect(urls().at(-1)).toBe("/?sections=cart-drawer");
  });
});
