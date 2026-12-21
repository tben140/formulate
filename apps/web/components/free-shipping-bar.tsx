import {
  freeShippingMessage,
  freeShippingProgress,
  type MoneyLike,
} from "@formulate/shopify";
import type { ReactNode } from "react";

interface FreeShippingBarProps {
  readonly subtotal: MoneyLike | null;
  /** Optional inline action (e.g. "Switch to 90 days for free delivery ->"). */
  readonly upgradeAction?: ReactNode;
  readonly className?: string;
}

/**
 * How far the cart or selected product is from free UK standard delivery (£40).
 *
 * Uses Green 1 Crisp Emerald (`bg-success` / `text-success`) across both
 * progress and unlocked states so positive delivery progress stays visually
 * distinct from vermilion purchase CTAs.
 *
 * The status element stays mounted even when there is nothing to say, empty
 * cart included. A live region is only reliably announced when its *text*
 * changes; one that appears already filled in is often skipped.
 */
export const FreeShippingBar = ({
  subtotal,
  upgradeAction,
  className = "",
}: FreeShippingBarProps) => {
  const progress = subtotal ? freeShippingProgress(subtotal) : null;

  return (
    <div
      className={
        progress
          ? `border-b border-border bg-surface-muted/60 px-4 py-3 ${className}`.trim()
          : className || undefined
      }
    >
      <div className="flex items-baseline justify-between gap-2">
        <p
          role="status"
          className={`text-sm ${progress?.kind === "unlocked" ? "font-medium text-success" : "text-foreground"}`}
        >
          {progress ? freeShippingMessage(progress) : null}
        </p>

        {progress ? (
          <span className="shrink-0 font-mono text-xs font-medium text-success">
            {progress.kind === "unlocked" ? "Unlocked" : "Free over £40"}
          </span>
        ) : null}
      </div>

      {progress ? (
        <>
          <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
            <div
              className="h-full rounded-full bg-success transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${Math.floor(progress.fraction * 100)}%` }}
            />
          </div>
          {progress.kind === "away" && upgradeAction ? (
            <div className="mt-2 text-xs text-foreground-muted">{upgradeAction}</div>
          ) : null}
        </>
      ) : null}
    </div>
  );
};
