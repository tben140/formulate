"use client";

import type { NavGroup, NavLink } from "@formulate/shopify";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ShopMenu } from "@/components/shop-menu";

/**
 * The collection links in the header, from the Shopify menu (SHO-60).
 *
 * A client component only to mark the current page: `aria-current="page"`
 * tells a screen reader which link is where they are, and the underline shows
 * it. The links themselves come from the server.
 *
 * As on the theme (sections/header.liquid): from `md` up it shares one row
 * with the wordmark, search and cart, taking the room left between them; below
 * `md` it drops to its own row. Either way the list scrolls sideways rather
 * than wrapping or pushing search and cart off the row, so the header keeps
 * one predictable height however many collections the merchant adds. When it
 * overflows, the right edge fades out as a cue that there's more (lifted while
 * a link has focus, so a keyboard user can always see it), and the current
 * collection is scrolled into view, since it may be past the edge.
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
  const [overflowing, setOverflowing] = useState(false);

  // The fade only while there's more to the right: on a wide screen the
  // whole menu may fit, and scrolled to the end there's nothing left to cue.
  // A faded last link would look disabled.
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const measure = () =>
      setOverflowing(element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
    measure();
    element.addEventListener("scroll", measure, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      element.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [links]);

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
    <div className="order-3 flex w-full items-center gap-5 text-sm whitespace-nowrap md:order-2 md:w-auto md:min-w-0 md:flex-1">
      {shopGroups.length > 0 ? <ShopMenu groups={shopGroups} /> : null}
      <ul
        ref={list}
        aria-label="Collections"
        data-overflowing={overflowing || undefined}
        className="-mr-4 flex min-w-0 flex-1 gap-5 overflow-x-auto pr-4 pb-1 md:mr-0 md:pr-0 md:pb-0 data-overflowing:[mask-image:linear-gradient(to_right,black_85%,transparent)] data-overflowing:focus-within:[mask-image:none]"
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
