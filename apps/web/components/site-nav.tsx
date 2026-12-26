"use client";

import type { NavGroup, NavLink } from "@formulate/shopify";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ShopMenu } from "@/components/shop-menu";

/**
 * The collection links in the header, from the Shopify menu (SHO-60).
 *
 * A client component only to mark the current page: `aria-current="page"`
 * tells a screen reader which link is where they are, and the underline shows
 * it. The links themselves come from the server.
 *
 * Below `md` the list scrolls sideways on its own row rather than wrapping, so
 * the header keeps one predictable height however many collections the
 * merchant adds. The right edge fades out as a cue that there's more, and the
 * current collection is scrolled into view, since it may be past the edge.
 *
 * The Shop dropdown (ShopMenu) comes first when the store has its menus.
 */
interface NavProps {
  readonly links: readonly NavLink[];
  readonly shopGroups?: readonly NavGroup[];
}

/** Reports the pathname, which is request data on a dynamic route, so it can suspend. */
const PathnameReporter = ({
  onChange,
}: {
  readonly onChange: (pathname: string) => void;
}) => {
  const pathname = usePathname();
  useLayoutEffect(() => onChange(pathname), [pathname, onChange]);
  return null;
};

/**
 * The list is part of the static shell (SHO-150), and only the current-page
 * mark waits for the pathname. The list stays mounted when that arrives, so an
 * open Shop menu stays open and a focused link keeps its focus.
 */
export const SiteNav = (props: NavProps) => {
  const [pathname, setPathname] = useState<string | null>(null);
  return (
    <>
      <SiteNavList {...props} pathname={pathname} />
      <Suspense fallback={null}>
        <PathnameReporter onChange={setPathname} />
      </Suspense>
    </>
  );
};

const SiteNavList = ({
  links,
  shopGroups = [],
  pathname,
}: {
  shopGroups?: readonly NavGroup[];
  links: readonly NavLink[];
  pathname: string | null;
}) => {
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
    <div className="order-3 flex w-full items-center gap-5 text-sm whitespace-nowrap md:order-2 md:w-auto md:flex-1">
      {shopGroups.length > 0 ? (
        <ShopMenu groups={shopGroups} pathname={pathname ?? ""} />
      ) : null}
      <ul
        ref={list}
        aria-label="Collections"
        className="-mr-4 flex min-w-0 flex-1 gap-5 overflow-x-auto pr-4 pb-1 md:mr-0 md:pr-0 md:pb-0 max-md:[mask-image:linear-gradient(to_right,black_85%,transparent)]"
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
