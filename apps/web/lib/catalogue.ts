import { setStorefrontLifetime } from "@/lib/storefront-cache";
import {
  collectionSort,
  CollectionCardsQuery,
  CollectionProductsQuery,
  pageVariables,
  productFiltersFromParams,
  ProductByHandleQuery,
  ShopPoliciesQuery,
} from "@formulate/shopify";
import { cacheTag } from "next/cache";
import { cache } from "react";

import { TAGS } from "./cache-tags";
import { storefront } from "./storefront";

/**
 * Per-request memoised loaders.
 *
 * A route's `generateMetadata` and its page both need the same product. The
 * Storefront client POSTs, and Next only dedupes GET fetches, so without this
 * every product page would query Shopify twice for identical data. `cache`
 * scopes the memo to one server request, so nothing is shared between
 * shoppers.
 */
/*
 * Cached Shopify reads (SHO-171). Each is tagged, and a Shopify Event clears
 * the tag when something it shows changes (app/api/shopify-events). The hourly
 * lifetime is the backstop, because Shopify doesn't guarantee delivery.
 *
 * Failed reads revalidate after one minute and expire after five. (Throwing out of a "use cache"
 * function fails prerendering, even when the caller catches it.)
 */

export const getProduct = async (handle: string) => {
  "use cache";
  cacheTag(TAGS.products, TAGS.product(handle));
  const result = await storefront.request(ProductByHandleQuery, { handle });
  setStorefrontLifetime(result.ok);
  return result;
};

/** The store's policies. An unwritten one is null, and its page is a 404. */
export const getPolicies = async () => {
  "use cache";
  const result = await storefront.request(ShopPoliciesQuery, {});
  setStorefrontLifetime(result.ok);
  return result;
};

/** The home page's category cards. */
export const getCollectionCards = async () => {
  "use cache";
  cacheTag(TAGS.collections);
  const result = await storefront.request(CollectionCardsQuery, {});
  setStorefrontLifetime(result.ok);
  return result;
};

/** The first few products of a collection, as the home page features them. */
export const getFeaturedProducts = async (handle: string, first: number) => {
  "use cache";
  cacheTag(TAGS.collection(handle), TAGS.collections);
  const result = await storefront.request(CollectionProductsQuery, { handle, first });
  setStorefrontLifetime(result.ok);
  return result;
};

/** Products per page, the same as the theme's `paginate ... by 24`. */
export const COLLECTION_PAGE_SIZE = 24;

/**
/**
 * `listingQuery` is the Liquid-style filter and sort query string (SHO-153):
 * `filter.*` parameters and `sort_by`. `pageQuery` is the cursor (`after=…` or
 * `before=…`, SHO-44). Strings, not the parsed values, so React's per-render
 * cache can match them.
 */
export const getCollection = cache(
  async (handle: string, listingQuery = "", pageQuery = "") => {
    const params = new URLSearchParams(listingQuery);
    const { sortKey, reverse } = collectionSort(params);
    return storefront.request(CollectionProductsQuery, {
      handle,
      ...pageVariables(new URLSearchParams(pageQuery), COLLECTION_PAGE_SIZE),
      filters: productFiltersFromParams(params),
      sortKey,
      reverse,
    });
  },
);
