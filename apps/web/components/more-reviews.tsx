"use client";

import {
  summaryForReviews,
  type PublicReview,
  type ReviewSummary,
} from "@formulate/shopify";
import { useRef, useState, type ReactNode } from "react";

import { ReviewItem } from "./review-item";
import { ReviewsSummary } from "./reviews-summary";

/** What a screen reader hears once a page has been added. */
const addedMessage = (added: number, shown: number, more: boolean): string =>
  [
    added === 0
      ? "No reviews were added."
      : `${added} more ${added === 1 ? "review" : "reviews"} added, ${shown} shown.`,
    more ? "" : "That's all of them.",
  ]
    .join(" ")
    .trim();

/**
 * A list with more pages: the summary, page one (server-rendered, passed as
 * children) and "Show more reviews". The summary lives here because only the
 * browser ever holds the complete list, and can then find it contradicts it.
 */
export const MoreReviews = ({
  handle,
  summary,
  firstRatings,
  children,
}: {
  readonly handle: string;
  readonly summary: ReviewSummary | null;
  /** Page one's ratings, for checking the summary against the whole list. */
  readonly firstRatings: readonly number[];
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

  const rated = [...firstRatings.map((rating) => ({ rating })), ...reviews];

  const load = async () => {
    if (next === null || busy.current) return;
    busy.current = true;
    setState("loading");
    setMessage("");
    try {
      const response = await fetch(
        `/products/${encodeURIComponent(handle)}/reviews?page=${next}`,
      );
      const body = (await response.json()) as
        { ok: true; reviews: PublicReview[]; hasMore: boolean } | { ok: false };
      if (!body.ok) throw new Error("reviews");
      setReviews((current) => [...current, ...body.reviews]);
      // The route serves up to page 100 (MAX_PAGE in apps/api/src/reviews.ts).
      setNext(body.hasMore && next < 100 ? next + 1 : null);
      setHasMore(body.hasMore);
      const added = body.reviews.length;
      setMessage(addedMessage(added, rated.length + added, body.hasMore));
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
