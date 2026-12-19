import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { ProductReviews } from "./product-reviews";

vi.mock("@/lib/site", () => ({ absoluteUrl: (path: string) => path }));
vi.mock("./review-item", () => ({ ReviewItem: () => null }));
vi.mock("@/lib/reviews", () => ({
  fetchReviews: async () => ({
    reviews: [{ id: 1, rating: 3, sample: false }],
    hasMore: false,
  }),
}));

it("publishes the aggregate only when both count and average match the complete list", async () => {
  for (const [count, average, expected] of [
    [17, 4.8, false],
    [1, 4, false],
    [1, 3, true],
  ] as const) {
    const html = renderToStaticMarkup(
      await ProductReviews({ handle: "demo", summary: { count, average } }),
    );
    expect(html.includes('"aggregateRating"')).toBe(expected);
  }
});
