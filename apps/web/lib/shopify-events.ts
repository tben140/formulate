import { createHmac, timingSafeEqual } from "node:crypto";

import { TAGS } from "./cache-tags";

/**
 * Shopify Events (SHO-171): checking a delivery came from Shopify, and turning
 * it into the cache tags to clear. Pure, so it's unit-tested; the route in
 * app/api/shopify-events only wires it to the request and `revalidateTag`.
 */

/**
 * Whether `Shopify-Hmac-Sha256` is the HMAC-SHA256 of the raw body under the
 * app's client secret. Constant-time, and false for anything malformed.
 */
export const isFromShopify = (
  rawBody: string,
  signature: string | null,
  secret: string,
): boolean => {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
};

interface ProductData {
  readonly handle?: string | null;
  readonly collections?: {
    readonly nodes?: readonly { readonly handle?: string | null }[];
  } | null;
}

/** The `data` our subscriptions' queries return (shopify.app.toml [events]). */
export interface EventData {
  readonly product?: ProductData | null;
  readonly collection?: { readonly handle?: string | null } | null;
  readonly inventoryItem?: {
    readonly variant?: { readonly product?: ProductData | null } | null;
  } | null;
}

const productTags = (product: ProductData | null | undefined): string[] => {
  if (!product?.handle) return [];
  return [
    TAGS.product(product.handle),
    ...(product.collections?.nodes ?? [])
      .map((node) => node.handle)
      .filter((handle): handle is string => Boolean(handle))
      .map((handle) => TAGS.collection(handle)),
  ];
};

/**
 * Whether a delivery is an update whose query gave nothing usable: GraphQL
 * `errors`, or the queried resource came back null or without its handle
 * (Shopify allows that without errors). Either way its own tag can't be named,
 * so the route answers 503 and Shopify retries. Create and delete need no
 * data, so they never count.
 */
export const queryFailed = (
  topic: string,
  action: string,
  errors: readonly unknown[] | undefined,
  data: EventData | null | undefined,
): boolean => {
  if (action !== "update") return false;
  if (errors?.length) return true;
  switch (topic) {
    case "Product":
      return !data?.product?.handle;
    case "InventoryItem":
      return !data?.inventoryItem?.variant?.product?.handle;
    case "Collection":
      return !data?.collection?.handle;
    default:
      return false;
  }
};

/**
 * Shopify supplies current handles and a bounded collection list. Renames,
 * deletions and membership changes can therefore leave old URLs unaddressed.
 * Invalidate the shared product and listing tags as well. Inventory changes
 * do not rename products, so keep their product invalidation targeted.
 */
export const tagsForDelivery = (
  topic: string,
  _action: string,
  data: EventData | null | undefined,
): string[] => {
  const tags = new Set<string>();
  if (topic === "Product") {
    productTags(data?.product).forEach((tag) => tags.add(tag));
  }
  if (topic === "InventoryItem") {
    const product = productTags(data?.inventoryItem?.variant?.product);
    // Without a handle there's no telling which product's stock changed.
    (product.length > 0 ? product : [TAGS.products]).forEach((tag) => tags.add(tag));
  }
  if (topic === "Collection") {
    if (data?.collection?.handle) tags.add(TAGS.collection(data.collection.handle));
  }
  if (topic === "Product" || topic === "Collection") {
    // Menus link products and collections by handle, and the home page joins on it.
    tags.add(TAGS.menus);
    tags.add(TAGS.products);
    tags.add(TAGS.collections);
    tags.add(TAGS.sitemap);
  }
  if (topic === "InventoryItem") tags.add(TAGS.collections);
  return [...tags];
};
