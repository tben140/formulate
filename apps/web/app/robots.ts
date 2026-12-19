import type { MetadataRoute } from "next";

import { absoluteUrl, isIndexable } from "@/lib/site";

/**
 * robots.txt. Every deployment allows crawling; only production names the
 * sitemap.
 *
 * Previews stay out of search through the `noindex` that app/layout.tsx puts
 * on every page they serve. That only works if a crawler may read the page:
 * a preview that disallowed crawling here would hide its own `noindex`, and a
 * preview URL linked from elsewhere could then be listed anyway, from the link
 * alone. Cart and checkout redirects have no page-level noindex to read.
 */
const robots = (): MetadataRoute.Robots =>
  isIndexable
    ? {
        // /cart/ makes a cart and redirects to checkout (app/cart/[lines]).
        // /account is personal, and to a crawler only ever a redirect to
        // Shopify's sign-in. The pages say noindex too.
        rules: {
          userAgent: "*",
          allow: "/",
          disallow: ["/cart/", "/checkout", "/account"],
        },
        sitemap: absoluteUrl("/sitemap.xml"),
      }
    : { rules: { userAgent: "*", allow: "/", disallow: ["/cart/", "/checkout"] } };

export { robots as default };
