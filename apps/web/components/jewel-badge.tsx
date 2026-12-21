import type { ReactNode } from "react";

export type BadgeMaterial =
  | "gold_foil"
  | "silver_foil"
  | "bronze_foil"
  | "emerald"
  | "ruby"
  | "sapphire"
  | "amethyst"
  | "amber"
  | "obsidian"
  | "rose"
  | "ultraviolet";

interface JewelBadgeProps {
  readonly material: BadgeMaterial;
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * Token-backed Precious Metal foil and Gemstone badge primitive.
 *
 * Every material maps to verified WCAG AA/AAA custom properties from
 * `@formulate/tokens` (AAA for the three metallic foils, AA for gemstones and
 * Black Friday ultraviolet). Cap cards at two badges to avoid visual noise.
 */
export const JewelBadge = ({ material, children, className = "" }: JewelBadgeProps) => (
  <span data-material={material} className={`dh-jewel-badge ${className}`.trim()}>
    {children}
  </span>
);
