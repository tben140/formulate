"use client";

import dynamic from "next/dynamic";

/**
 * Hydrogen's Shop Pay button, in its own file. The cart drawer is on every
 * page, so importing it directly put Hydrogen's code in every page's first
 * load. It draws nothing until Shop Pay's own script arrives, so there's
 * nothing to render on the server.
 */
export const ShopPayButton = dynamic(
  () => import("@shopify/hydrogen/react").then((module) => module.ShopPayButton),
  { ssr: false },
);
