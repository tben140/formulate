import { summaryForReviews, type ReviewSummary } from "@formulate/shopify";

import { fetchReviews } from "@/lib/reviews";
import { absoluteUrl } from "@/lib/site";

import { JsonLd } from "./json-ld";

import { MoreReviews } from "./more-reviews";
import { ReviewItem } from "./review-item";
import { ReviewsSummary } from "./reviews-summary";

const matchesPublicReviews = (
  first: Awaited<ReturnType<typeof fetchReviews>>,
  summary: ReviewSummary | null,
): boolean => {
  /*
   * Google shows stars in search results from AggregateRating, and requires
   * it to reflect genuine reviews. So it's emitted only when none of the
   * reviews are samples: invented reviews must never reach search. Only one
   * page is known here, so only a product whose reviews fit on it qualifies.
   */
  return (
    !!first &&
    first.reviews.length > 0 &&
    first.reviews.every(
      (review) =>
        !review.sample &&
        Number.isInteger(review.rating) &&
        review.rating >= 1 &&
        review.rating <= 5,
    ) &&
    // The metafields and public rows can refresh independently.
    summary?.count === first.reviews.length &&
    new Set(first.reviews.map((review) => review.id)).size === summary.count &&
    summary.average ===
      Math.round(
        (first.reviews.reduce((sum, review) => sum + review.rating, 0) * 10) /
          summary.count,
      ) /
        10 &&
    // Later pages, loaded in the browser, could hold a sample this can't see.
    !first.hasMore
  );
};

/**
 * The product's reviews (Judge.me via the Worker), below the product.
 *
 * An async Server Component behind <Suspense>, like PairsWellWith: the
 * reviews stream in after the product and never hold up the page. Rendered on
 * the server, so no third-party script reaches the browser.
 *
 * Without reviews it says so and stops; if they can't be loaded it renders
 * nothing, because a missing reviews list is not a reason for the page to error.
 */
export const ProductReviews = async ({
  handle,
  summary,
}: {
  readonly handle: string;
  readonly summary: ReviewSummary | null;
}) => {
  const first = await fetchReviews(handle);
  // Without the list (no API, or it failed), the section still stands while
  // there's a summary: the stars under the title link here.
  if (!first && !summary) return null;

  const genuine = matchesPublicReviews(first, summary);
  const list =
    first && first.reviews.length > 0 ? (
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {first.reviews.map((review) => (
          <ReviewItem key={review.id} review={review} />
        ))}
      </ul>
    ) : null;

  return (
    <section
      id="reviews"
      aria-labelledby="reviews-heading"
      className="mt-12 border-t border-border pt-8"
    >
      {summary && genuine ? (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "Product",
            "@id": `${absoluteUrl(`/products/${handle}`)}#product`,
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: summary.average,
              reviewCount: summary.count,
              bestRating: 5,
              worstRating: 1,
            },
          }}
        />
      ) : null}
      <h2 id="reviews-heading" className="text-xl font-semibold">
        Reviews
      </h2>
      {/* Even when page 1 showed nothing (the Worker can filter a whole page
          out), a next page may still have reviews. */}
      {first?.hasMore ? (
        <MoreReviews
          // A refresh can bring a different page one, and every later page has
          // then shifted. The pages already loaded would repeat or skip reviews.
          key={first.reviews.map((review) => review.id).join()}
          handle={handle}
          summary={summary}
          first={first.reviews.map(({ id, rating }) => ({ id, rating }))}
        >
          {list}
        </MoreReviews>
      ) : (
        <>
          <ReviewsSummary
            summary={first ? summaryForReviews(summary, first.reviews, false) : summary}
          />
          {list}
        </>
      )}
      {first && first.reviews.length === 0 && !first.hasMore ? (
        <p className="mt-3 text-foreground-muted">No reviews yet.</p>
      ) : null}
    </section>
  );
};
