import { setStorefrontLifetime } from "@/lib/storefront-cache";
import {
  LEGAL_MENU_HANDLE,
  NAV_MENU_HANDLE,
  NavMenuQuery,
  SHOP_MENU_HANDLES,
  toNavGroup,
  toNavLinks,
  type NavGroup,
  type NavLink,
} from "@formulate/shopify";
import { cacheTag } from "next/cache";

import { TAGS } from "@/lib/cache-tags";
import { storefront } from "@/lib/storefront";

/**
 * Links from a Shopify menu (SHO-60), as app paths.
 *
 * A failed or missing menu returns no links rather than an error: the page
 * still works without them, and a navigation outage shouldn't take it down.
 *
 * Cached ("use cache", tagged `menu:<handle>`, hourly, and cleared by
 * collection events, as a menu links collections by handle): menus change rarely,
 * and the layout and a page can both need the same menu in one render.
 */
const getMenuLinks = async (handle: string): Promise<NavLink[]> => {
  "use cache";
  cacheTag(TAGS.menus, `menu:${handle}`);
  const result = await storefront.request(NavMenuQuery, { handle });
  // Retry an outage after a minute. Throwing instead would fail prerendering.
  setStorefrontLifetime(result.ok);
  return result.ok ? toNavLinks(result.data.menu?.items) : [];
};

/** The header's collection links. */
export const getNavLinks = () => getMenuLinks(NAV_MENU_HANDLE);

/** The footer's policy links. */
export const getLegalLinks = () => getMenuLinks(LEGAL_MENU_HANDLE);

/**
 * The header's Shop dropdown: a group per menu in SHOP_MENU_HANDLES, in that
 * order, leaving out any that failed or have no links. Like the links above,
 * a failure costs the dropdown, not the page.
 */
export const getShopGroups = async (): Promise<NavGroup[]> => {
  "use cache";
  cacheTag(TAGS.menus);
  for (const handle of SHOP_MENU_HANDLES) cacheTag(`menu:${handle}`);
  const results = await Promise.all(
    SHOP_MENU_HANDLES.map((handle) => storefront.request(NavMenuQuery, { handle })),
  );
  setStorefrontLifetime(results.every((result) => result.ok));
  return results.flatMap((result) =>
    result.ok ? (toNavGroup(result.data.menu) ?? []) : [],
  );
};
