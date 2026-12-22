import { ratingLabel, type ReviewSummary } from "@formulate/shopify";

import { Stars } from "./stars";

/** The average and count above a product's reviews; nothing without them. */
export const ReviewsSummary = ({
  summary,
}: {
  readonly summary: ReviewSummary | null;
}) =>
  summary ? (
    <p className="mt-2 flex items-center gap-2 text-sm">
      <Stars value={summary.average} label={ratingLabel(summary)} />
      <span aria-hidden="true">
        {summary.average} · {summary.count} {summary.count === 1 ? "review" : "reviews"}
      </span>
    </p>
  ) : null;
