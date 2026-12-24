import { describe, expect, it } from "vitest";

import {
  formatReviewDate,
  ratingLabel,
  reviewSummary,
  reviewerDisplayName,
  reviewsAddedMessage,
  starFills,
  summaryForReviews,
  uniqueReviews,
} from "./reviews";

const rating = (value: string, scaleMax = "5.0") => ({
  value: JSON.stringify({ value, scale_min: "1.0", scale_max: scaleMax }),
});

describe("reviewSummary", () => {
  it("rejects invalid scales, out-of-range ratings and partial counts", () => {
    for (const [value, scale, count] of [
      ["7", "5", "1"],
      ["4", "0", "2"],
      ["4", "5", "2x"],
      ["4", "5", "1.5"],
    ] as const) {
      expect(
        reviewSummary({ rating: rating(value, scale), ratingCount: { value: count } }),
      ).toBeNull();
    }
  });

  it("reads Shopify's standard rating metafields", () => {
    expect(
      reviewSummary({ rating: rating("4.5"), ratingCount: { value: "12" } }),
    ).toEqual({
      average: 4.5,
      count: 12,
    });
  });

  it("normalises a rating written on another scale to five stars", () => {
    expect(
      reviewSummary({ rating: rating("8", "10"), ratingCount: { value: "3" } })?.average,
    ).toBe(4);
  });

  it("is null without reviews, or with fields it can't read", () => {
    expect(reviewSummary({ rating: null, ratingCount: null })).toBeNull();
    expect(
      reviewSummary({ rating: rating("4.5"), ratingCount: { value: "0" } }),
    ).toBeNull();
    expect(
      reviewSummary({ rating: { value: "not json" }, ratingCount: { value: "2" } }),
    ).toBeNull();
  });
});

describe("labels", () => {
  it("says the rating in words, singular and plural", () => {
    expect(ratingLabel({ average: 4.5, count: 12 })).toBe(
      "4.5 out of 5 stars from 12 reviews",
    );
    expect(ratingLabel({ average: 5, count: 1 })).toBe("5 out of 5 stars from 1 review");
  });

  it("fills stars partially", () => {
    expect(starFills(3.5)).toEqual([1, 1, 1, 0.5, 0]);
  });

  it("shows a first name and initial, never a full name", () => {
    expect(reviewerDisplayName("Sam Taylor")).toBe("Sam T.");
    expect(reviewerDisplayName("  sam  de  la  cruz ")).toBe("sam C.");
    expect(reviewerDisplayName("Sam")).toBe("Sam");
    expect(reviewerDisplayName("")).toBe("Anonymous");
  });

  it("formats dates in London time", () => {
    expect(formatReviewDate("2026-10-08T23:30:00Z")).toBe("9 October 2026");
    expect(formatReviewDate("nonsense")).toBe("");
  });
});

describe("summaryForReviews", () => {
  const rated = (...ratings: number[]) => ratings.map((value) => ({ rating: value }));

  it("keeps a summary that matches the whole list, allowing for rounding", () => {
    for (const average of [4.7, 4.6]) {
      const summary = { count: 3, average };
      expect(summaryForReviews(summary, rated(5, 5, 4), false)).toBe(summary);
    }
  });

  it("allows exactly one rounding step, whichever way floating point falls", () => {
    for (const [stars, average] of [
      [3, 3.1],
      [4, 4.1],
      [4, 3.9],
    ] as const) {
      const summary = { count: 8, average };
      const list = rated(...Array<number>(8).fill(stars));
      expect(summaryForReviews(summary, list, false)).toBe(summary);
      expect(
        summaryForReviews({ count: 8, average: stars + 0.2 }, list, false),
      ).toBeNull();
    }
  });

  it("checks the average once every review is loaded, though more may be offered", () => {
    const list = rated(...Array<number>(10).fill(5));
    expect(summaryForReviews({ count: 10, average: 4 }, list, true)).toBeNull();
    const summary = { count: 10, average: 5 };
    expect(summaryForReviews(summary, list, true)).toBe(summary);
  });

  it("drops one with a different count or average, or above an empty list", () => {
    expect(summaryForReviews({ count: 17, average: 5 }, rated(5), false)).toBeNull();
    expect(summaryForReviews({ count: 1, average: 4 }, rated(3), false)).toBeNull();
    expect(summaryForReviews({ count: 17, average: 4.8 }, [], false)).toBeNull();
  });

  it("keeps one it can't check yet, and has nothing to show without one", () => {
    const summary = { count: 17, average: 4.8 };
    expect(summaryForReviews(summary, rated(5), true)).toBe(summary);
    expect(summaryForReviews(null, rated(5), false)).toBeNull();
  });

  it("drops one the list is already past, with more to load", () => {
    expect(
      summaryForReviews({ count: 3, average: 5 }, rated(5, 5, 5, 5), true),
    ).toBeNull();
  });
});

describe("uniqueReviews", () => {
  it("keeps the first of each, in order", () => {
    const list = [{ id: 2 }, { id: 1 }, { id: 2, late: true }, { id: 3 }];
    expect(uniqueReviews(list)).toEqual([{ id: 2 }, { id: 1 }, { id: 3 }]);
  });
});

describe("reviewsAddedMessage", () => {
  it("says how many were added, and when that's the end", () => {
    expect(reviewsAddedMessage(10, 20, true)).toBe("10 more reviews added, 20 shown.");
    expect(reviewsAddedMessage(1, 21, false)).toBe(
      "1 more review added, 21 shown. That's all of them.",
    );
    expect(reviewsAddedMessage(0, 20, false)).toBe(
      "No reviews were added. That's all of them.",
    );
  });
});
