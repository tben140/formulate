import { SitemapCollectionsQuery, SitemapProductsQuery } from "@formulate/shopify";
import type { MetadataRoute } from "next";
import { cacheTag } from "next/cache";

import { TAGS } from "@/lib/cache-tags";
import { absoluteUrl } from "@/lib/site";
import { storefront } from "@/lib/storefront";
import { setStorefrontLifetime } from "@/lib/storefront-cache";

/**
 * Walks a Storefront connection to the end. 250 is the API's page maximum.
 * A failed page ends the walk with what was gathered so far: a partial sitemap
 * is better than none, and is kept only briefly (setStorefrontLifetime).
 */
const collectAll = async <T>(
  fetchPage: (after: string | null) => Promise<{
    nodes: readonly T[];
    pageInfo: { hasNextPage: boolean; endCursor?: string | null };
  } | null>,
): Promise<{ all: T[]; complete: boolean }> => {
  const all: T[] = [];
  let after: string | null = null;

  for (;;) {
    const page = await fetchPage(after);
    if (!page) return { all, complete: false };
    all.push(...page.nodes);
    if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor)
      return { all, complete: true };
    after = page.pageInfo.endCursor;
  }
};

/**
 * Every product and every non-empty collection the Headless channel can see,
 * which is exactly what this app can render. The theme's sitemap is Shopify's
 * own, at the store domain.
 */
const sitemap = async (): Promise<MetadataRoute.Sitemap> => {
  /*
   * Revalidated hourly and cleared by product and collection events (app/api/shopify-events). A sitemap
   * built once at deploy would miss new products; one built per request would
   * query Shopify for every crawler hit.
   */
  "use cache";
  cacheTag(TAGS.sitemap);

  const [products, collections] = await Promise.all([
    collectAll(async (after) => {
      const result = await storefront.request(SitemapProductsQuery, { after });
      return result.ok ? result.data.products : null;
    }),
    collectAll(async (after) => {
      const result = await storefront.request(SitemapCollectionsQuery, { after });
      return result.ok ? result.data.collections : null;
    }),
  ]);

  setStorefrontLifetime(products.complete && collections.complete);

  return [
    ...collections.all
      // An empty collection renders an empty page; listing it only wastes a
      // crawler's time on the site.
      .filter((collection) => collection.products.nodes.length > 0)
      .map((collection) => ({
        url: absoluteUrl(`/collections/${collection.handle}`),
        lastModified: collection.updatedAt,
      })),
    ...products.all.map((product) => ({
      url: absoluteUrl(`/products/${product.handle}`),
      lastModified: product.updatedAt,
    })),
  ];
};

export { sitemap as default };
