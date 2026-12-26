"use client";

import {
  reviewsAddedMessage,
  summaryForReviews,
  uniqueReviews,
  type PublicReview,
  type ReviewSummary,
} from "@formulate/shopify";
import { useRef, useState, type ReactNode } from "react";

import { ReviewItem } from "./review-item";
import { ReviewsSummary } from "./reviews-summary";

/**
 * A list with more pages: the summary, page one (server-rendered, passed as
 * children) and "Show more reviews". The summary lives here because only the
 * browser ever holds the complete list, and can then find it contradicts it.
 */
export const MoreReviews = ({
  handle,
  summary,
  first,
  children,
}: {
  readonly handle: string;
  readonly summary: ReviewSummary | null;
  /** Page one, for checking the summary, and later pages for repeats. */
  readonly first: readonly Pick<PublicReview, "id" | "rating">[];
  readonly children: ReactNode;
}) => {
  const [reviews, setReviews] = useState<readonly PublicReview[]>([]);
  const [next, setNext] = useState<number | null>(2);
  // Not the same as `next`: the page limit ends loading with reviews left over.
  const [hasMore, setHasMore] = useState(true);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  // A ref, not the state: a second click can land before React re-renders,
  // and would fetch and append the same page twice.
  const busy = useRef(false);

  const rated = [...first, ...reviews];

  const load = async () => {
    if (next === null || busy.current) return;
    busy.current = true;
    setState("loading");
    setMessage("");
    try {
      const response = await fetch(
        `/products/${encodeURIComponent(handle)}/reviews?page=${next}`,
        // Longer than the server's own limit (lib/reviews.ts), so its answer
        // arrives first. A stalled connection still ends in "try again".
        { signal: AbortSignal.timeout(15_000) },
      );
      const body = (await response.json()) as
        { ok: true; reviews: PublicReview[]; hasMore: boolean } | { ok: false };
      if (!body.ok) throw new Error("reviews");
      const seen = new Set(rated.map((review) => review.id));
      const fresh = uniqueReviews(body.reviews).filter((review) => !seen.has(review.id));
      setReviews((current) => [...current, ...fresh]);
      // The route serves up to page 100 (MAX_PAGE in apps/api/src/reviews.ts).
      setNext(body.hasMore && next < 100 ? next + 1 : null);
      setHasMore(body.hasMore);
      const added = fresh.length;
      setMessage(reviewsAddedMessage(added, rated.length + added, body.hasMore));
      setState("idle");
    } catch {
      setState("error");
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <ReviewsSummary summary={summaryForReviews(summary, rated, hasMore)} />
      {children}
      {reviews.length > 0 ? (
        <ul className="divide-y divide-border border-b border-border">
          {reviews.map((review) => (
            <ReviewItem key={review.id} review={review} />
          ))}
        </ul>
      ) : null}
      {/* Always here, so it still speaks when the last page removes the button. */}
      <p role="status" className="sr-only">
        {message}
      </p>
      {next !== null ? (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => void load()}
            aria-disabled={state === "loading"}
            className="rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-surface-muted"
          >
            {state === "loading" ? "Loading…" : "Show more reviews"}
          </button>
          {state === "error" ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              More reviews couldn&apos;t be loaded. Please try again.
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
};
