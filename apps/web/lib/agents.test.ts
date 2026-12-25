import { DEMO_STORE_NOTICE } from "@formulate/shopify";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The Markdown documents for AI agents, with the catalogue mocked. */

const mocks = vi.hoisted(() => ({
  getProduct: vi.fn(),
  getCollection: vi.fn(),
  request: vi.fn(),
}));

vi.mock("./catalogue", () => ({
  getProduct: mocks.getProduct,
  getCollection: mocks.getCollection,
}));
vi.mock("./storefront", () => ({ storefront: { request: mocks.request } }));

vi.stubEnv("SITE_URL", "https://www.example.co.uk");

const { collectionMarkdown, llmsTxt, markdownResponse, productMarkdown, searchMarkdown } =
  await import("./agents");

const gbp = (amount: string) => ({ amount, currencyCode: "GBP" });
const OFFLINE = {
  ok: false,
  error: { kind: "network", message: "offline", cause: null },
};
const NOTICE = `> **${DEMO_STORE_NOTICE.label}:** ${DEMO_STORE_NOTICE.message}`;

const PRODUCT = {
  title: "Whey *Protein*",
  handle: "whey-protein",
  description: "Builds [muscle](x). <b>Vanilla</b>",
  sellingPlanGroups: {
    nodes: [
      { appName: "294517", sellingPlans: { nodes: [{ id: "plan-real" }] } },
      // Shopify's seed plans: no owning app, so nothing can sell on them.
      { appName: null, sellingPlans: { nodes: [{ id: "plan-seed" }] } },
    ],
  },
  variants: {
    nodes: [
      {
        id: "variant-1",
        title: "Vanilla",
        price: gbp("32.95"),
        availableForSale: true,
        sellingPlanAllocations: {
          nodes: [
            {
              sellingPlan: { id: "plan-real", name: "Every 30 days, save 15%" },
              priceAdjustments: [{ price: gbp("28.01") }],
            },
            {
              sellingPlan: { id: "plan-seed", name: "Seed plan" },
              priceAdjustments: [],
            },
          ],
        },
      },
      {
        id: "variant-2",
        title: "Chocolate",
        price: gbp("32.95"),
        availableForSale: false,
        sellingPlanAllocations: { nodes: [] },
      },
    ],
  },
};

const card = (title: string, handle: string, from: string) => ({
  title,
  handle,
  priceRange: { minVariantPrice: gbp(from) },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("markdownResponse", () => {
  it("caches a document for an hour, and never caches a failure", () => {
    const ok = markdownResponse({ status: 200, body: "# Hi\n" });
    expect(ok.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(ok.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(ok.headers.get("vary")).toBe("accept");

    for (const status of [404, 503] as const) {
      const response = markdownResponse({ status, body: "" });
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });
});

describe("productMarkdown", () => {
  it("gives the options, stock and real subscriptions, under the demo notice", async () => {
    mocks.getProduct.mockResolvedValue({ ok: true, data: { product: PRODUCT } });

    const { status, body } = await productMarkdown("whey-protein");

    expect(status).toBe(200);
    expect(body).toContain("# Whey \\*Protein\\*");
    expect(body).toContain(NOTICE);
    // Product copy can't add links or tags to the document.
    expect(body).toContain("Builds \\[muscle\\](x). \\<b\\>Vanilla\\</b\\>");
    expect(body).toContain("- **Vanilla**: £32.95, in stock (variant `variant-1`)");
    expect(body).toContain(
      "  - Subscribe: Every 30 days, save 15%, £28.01 a delivery (selling plan `plan-real`)",
    );
    expect(body).not.toContain("plan-seed");
    expect(body).toContain("- **Chocolate**: £32.95, sold out");
    expect(body).toContain("Page: https://www.example.co.uk/products/whey-protein");
  });

  it("is 404 for no product and 503 when Shopify doesn't answer", async () => {
    mocks.getProduct.mockResolvedValue({ ok: true, data: { product: null } });
    mocks.request.mockResolvedValue({ ok: true, data: { product: null } });
    expect((await productMarkdown("gone")).status).toBe(404);

    mocks.getProduct.mockResolvedValue(OFFLINE);
    mocks.request.mockResolvedValue(OFFLINE);
    expect((await productMarkdown("whey-protein")).status).toBe(503);
  });

  it("asks Shopify again rather than reuse a page's failed read", async () => {
    mocks.getProduct.mockResolvedValue(OFFLINE);
    mocks.request.mockResolvedValue({ ok: true, data: { product: PRODUCT } });
    expect((await productMarkdown("whey-protein")).status).toBe(200);
  });

  it("asks again before saying there's no such product", async () => {
    mocks.getProduct.mockResolvedValue({ ok: true, data: { product: null } });
    mocks.request.mockResolvedValue({ ok: true, data: { product: PRODUCT } });
    expect((await productMarkdown("whey-protein")).status).toBe(200);
  });
});

describe("collectionMarkdown", () => {
  it("links each product's Markdown page", async () => {
    mocks.getCollection.mockResolvedValue({
      ok: true,
      data: {
        collection: {
          title: "Protein",
          description: "",
          products: { nodes: [card("Whey Protein", "whey-protein", "32.95")] },
        },
      },
    });

    const { status, body } = await collectionMarkdown("protein");

    expect(status).toBe(200);
    expect(body).toContain(NOTICE);
    expect(body).toContain(
      "- [Whey Protein](https://www.example.co.uk/products/whey-protein.md): from £32.95",
    );
  });

  it("says when a collection is empty, and fails like products", async () => {
    mocks.getCollection.mockResolvedValue({
      ok: true,
      data: { collection: { title: "New", description: "", products: { nodes: [] } } },
    });
    expect((await collectionMarkdown("new")).body).toContain(
      "No products in this collection.",
    );

    mocks.getCollection.mockResolvedValue({ ok: true, data: { collection: null } });
    expect((await collectionMarkdown("gone")).status).toBe(404);
    mocks.getCollection.mockResolvedValue(OFFLINE);
    expect((await collectionMarkdown("protein")).status).toBe(503);
  });
});

describe("searchMarkdown", () => {
  it("lists matching products, skipping other result types", async () => {
    mocks.request.mockResolvedValue({
      ok: true,
      data: {
        search: {
          nodes: [
            { __typename: "Product", ...card("Creatine", "creatine", "19.95") },
            { __typename: "Page", title: "About" },
          ],
        },
      },
    });

    const { body } = await searchMarkdown("creatine");

    expect(mocks.request.mock.calls[0]?.[1]).toEqual({ query: "creatine", first: 20 });
    expect(body).toContain("# Search: creatine");
    expect(body).toContain(
      "- [Creatine](https://www.example.co.uk/products/creatine.md)",
    );
    expect(body).not.toContain("About");
  });

  it("asks Shopify nothing for an empty query, and fails when it can't answer", async () => {
    expect((await searchMarkdown("")).body).toContain("No products match.");
    expect(mocks.request).not.toHaveBeenCalled();

    mocks.request.mockResolvedValue(OFFLINE);
    expect((await searchMarkdown("x")).status).toBe(503);
  });
});

describe("llmsTxt", () => {
  const collections = {
    ok: true,
    data: {
      collections: {
        nodes: [
          { title: "Protein", handle: "protein", products: { nodes: [{ id: "p" }] } },
          { title: "Empty", handle: "empty", products: { nodes: [] } },
        ],
      },
    },
  };
  const policies = {
    ok: true,
    data: {
      shop: {
        privacyPolicy: { title: "Privacy policy", handle: "privacy-policy" },
        refundPolicy: null,
        termsOfService: null,
        shippingPolicy: { title: "Shipping policy", handle: "shipping-policy" },
        subscriptionPolicy: null,
      },
    },
  };

  it("points agents at the catalogue, UCP and the policies, and says checkout is a test", async () => {
    mocks.request.mockResolvedValueOnce(collections).mockResolvedValueOnce(policies);

    const { status, body } = await llmsTxt();

    expect(status).toBe(200);
    expect(body).toContain(NOTICE);
    expect(body).toContain(
      "- [Protein](https://www.example.co.uk/collections/protein.md)",
    );
    expect(body).not.toContain("Empty");
    expect(body).toContain("https://www.example.co.uk/.well-known/ucp");
    expect(body).toContain("no one is charged and nothing ships");
    expect(body).toContain(
      "- [Privacy policy](https://www.example.co.uk/policies/privacy-policy)",
    );
    expect(body).toContain(
      "- [Shipping policy](https://www.example.co.uk/policies/shipping-policy)",
    );
  });

  it("is unavailable when either query fails", async () => {
    mocks.request.mockResolvedValueOnce(collections).mockResolvedValueOnce(OFFLINE);
    expect((await llmsTxt()).status).toBe(503);
  });
});
