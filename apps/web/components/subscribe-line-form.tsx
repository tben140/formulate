"use client";

import { subscribeOfferLabel, type SubscribeOffer } from "@formulate/shopify";
import { useActionState, useEffect } from "react";

import { subscribeCartLine } from "@/app/actions/cart";

/**
 * "Subscribe & save" on a one-time cart line (packages/shopify cart-offers).
 *
 * Its own component for the error: if Shopify refuses the plan, the line
 * stays one-time and the shopper is told why, announced as an alert.
 */
export const SubscribeLineForm = ({
  lineId,
  productTitle,
  offer,
  onPending,
}: {
  readonly lineId: string;
  readonly productTitle: string;
  readonly offer: SubscribeOffer;
  /** Told while the switch is in flight, so the drawer can hold checkout. */
  readonly onPending?: (lineId: string, pending: boolean) => void;
}) => {
  const [state, action, pending] = useActionState(subscribeCartLine, { error: null });
  useEffect(() => {
    if (!pending) return;
    onPending?.(lineId, true);
    // A successful switch removes this form before it can render idle again.
    return () => onPending?.(lineId, false);
  }, [onPending, lineId, pending]);

  return (
    <form action={action} className="mt-1">
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="sellingPlanId" value={offer.sellingPlanId} />
      <button
        type="submit"
        disabled={pending}
        className="text-xs font-medium text-brand-600 underline underline-offset-2 disabled:cursor-wait"
      >
        {subscribeOfferLabel(offer)}
        <span className="sr-only">
          {" "}
          on {productTitle}, {offer.planName}
        </span>
      </button>
      {state.error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
};
