"use client";

import type { NavGroup, NavLink } from "@formulate/shopify";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { ShopMenu } from "@/components/shop-menu";

/**
 * The collection links in the header, from the Shopify menu (SHO-60).
 *
 * A client component only to mark the current page: `aria-current="page"`
 * tells a screen reader which link is where they are, and the underline shows
 * it. The links themselves come from the server.
 *
 * Below `lg` the list scrolls sideways on its own row rather than wrapping, so
 * the header keeps one predictable height however many collections the
 * merchant adds. The right edge fades out as a cue that there's more, and the
 * current collection is scrolled into view, since it may be past the edge.
 * The fade lifts while a link has focus, so a keyboard user can always see it.
 *
 * The Shop dropdown (ShopMenu) comes first when the store has its menus.
 */
export const SiteNav = ({
  links,
  shopGroups = [],
}: {
  links: readonly NavLink[];
  shopGroups?: readonly NavGroup[];
}) => {
  const pathname = usePathname();
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list.current || !current) return;
    // scrollLeft, not scrollIntoView: that could also scroll the page itself.
    // Both offsets are from the header (it's positioned), so the difference is
    // the link's place in the list, past the Shop button.
    const offsetLeft = current.offsetLeft - list.current.offsetLeft;
    const { offsetWidth } = current;
    const { scrollLeft, clientWidth } = list.current;
    if (offsetLeft < scrollLeft || offsetLeft + offsetWidth > scrollLeft + clientWidth) {
      list.current.scrollLeft = offsetLeft - (clientWidth - offsetWidth) / 2;
    }
  }, [pathname]);

  if (links.length === 0 && shopGroups.length === 0) return null;

  // Shop sits outside the scrolling list: the list's fade (a mask) would also
  // fade the dropdown's panel, and Shop should never scroll out of reach.
  return (
    <div className="flex w-full items-center gap-5 text-sm whitespace-nowrap">
      {shopGroups.length > 0 ? <ShopMenu groups={shopGroups} /> : null}
      <ul
        ref={list}
        aria-label="Collections"
        className="-mr-4 flex min-w-0 flex-1 gap-5 overflow-x-auto pr-4 pb-1 lg:mr-0 lg:pr-0 lg:pb-0 max-lg:[mask-image:linear-gradient(to_right,black_85%,transparent)] max-lg:focus-within:[mask-image:none]"
      >
        {links.map((link) => {
          const current = pathname === link.path;
          return (
            <li key={link.id}>
              <Link
                href={link.path}
                aria-current={current ? "page" : undefined}
                className={`underline-offset-4 hover:text-foreground hover:underline ${
                  current
                    ? "font-medium text-foreground underline"
                    : "text-foreground-muted"
                }`}
              >
                {link.title}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
