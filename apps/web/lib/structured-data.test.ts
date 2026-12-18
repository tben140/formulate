import { describe, expect, it } from "vitest";

import { productFixture } from "@/test/fixtures/product";

import {
  breadcrumbJsonLd,
  metaDescription,
  plainText,
  productJsonLd,
  serialiseJsonLd,
} from "./structured-data";

describe("productJsonLd", () => {
  const data = productJsonLd(productFixture);

  it("describes the product at its canonical URL", () => {
    expect(data["@type"]).toBe("Product");
    expect(data.url).toMatch(/\/products\/magnesium-glycinate$/);
    expect(data.brand).toEqual({ "@type": "Brand", name: "Double Helix" });
    expect(data.image).toEqual([
      "https://cdn.shopify.com/a.jpg",
      "https://cdn.shopify.com/b.jpg",
    ]);
  });

  it("gives each variant its own offer and availability", () => {
    expect(data.offers).toHaveLength(2);
    expect(data.offers[0]).toMatchObject({
      price: "16.00",
      priceCurrency: "GBP",
      availability: "https://schema.org/InStock",
      sku: "MAG-60",
      name: "60 capsules",
    });
    expect(data.offers[1]?.availability).toBe("https://schema.org/OutOfStock");
    expect(data.offers[1]).not.toHaveProperty("sku");
  });

  it("doesn't name an offer 'Default Title'", () => {
    const single = {
      ...productFixture,
      variants: {
        nodes: [{ ...productFixture.variants.nodes[0], title: "Default Title" }],
      },
    } as typeof productFixture;
    expect(productJsonLd(single).offers[0]).not.toHaveProperty("name");
  });
});

describe("breadcrumbJsonLd", () => {
  it("numbers crumbs from 1 with absolute URLs", () => {
    const list = breadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Gut Health", path: "/collections/gut-health" },
    ]);
    expect(list.itemListElement[1]).toMatchObject({
      position: 2,
      name: "Gut Health",
    });
    expect(list.itemListElement[1]?.item).toMatch(
      /^https?:\/\/.+\/collections\/gut-health$/,
    );
  });
});

describe("serialiseJsonLd", () => {
  it("can't be broken out of a script element by merchant text", () => {
    const json = serialiseJsonLd({
      description: "</script><script>alert(1)</script> & more",
    });
    expect(json).not.toMatch(/[<>&]/);
    expect(JSON.parse(json).description).toBe(
      "</script><script>alert(1)</script> & more",
    );
  });

  it("escapes the line separators older parsers choke on", () => {
    expect(serialiseJsonLd({ a: "x y z" })).toBe('{"a":"x\\u2028y\\u2029z"}');
  });
});

describe("plainText", () => {
  it("repairs the seams where Shopify joined paragraphs", () => {
    expect(plainText("Two strength options.This is  a draft\n")).toBe(
      "Two strength options. This is a draft",
    );
  });
});

describe("metaDescription", () => {
  it("leaves short text alone", () => {
    expect(metaDescription("Short.")).toBe("Short.");
  });

  it("cuts at a word boundary and adds an ellipsis", () => {
    const text = "word ".repeat(60);
    const result = metaDescription(text);
    expect(result.length).toBeLessThanOrEqual(155);
    expect(result.endsWith("word…")).toBe(true);
  });
});
