import type { AnchorHTMLAttributes } from "react";

/** components/link.tsx without Next's router: a plain anchor. */
const Link = ({
  href,
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
  <a href={href} {...props}>
    {children}
  </a>
);

export default Link;
