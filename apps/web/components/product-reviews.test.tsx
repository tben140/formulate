import { render, screen } from "@testing-library/react";
import { axe } from "jest-axe";
import { afterEach, expect, it, vi } from "vitest";

import { ProductReviews } from "./product-reviews";

const { fetchReviews } = vi.hoisted(() => ({ fetchReviews: vi.fn() }));
vi.mock("@/lib/site", () => ({ absoluteUrl: (path: string) => path }));
vi.mock("@/lib/reviews", () => ({ fetchReviews }));

const review = {
  id: 1,
  rating: 3,
  title: "Does the job",
  body: "Mixes well.",
  author: "Sam T.",
  createdAt: "2026-10-12T09:00:00Z",
  verifiedBuyer: true,
  pictures: ["https://pub-images.judge.me/judgeme/photo.jpg"],
  sample: false,
};

const page = (over: { reviews?: (typeof review)[]; hasMore?: boolean } = {}) =>
  fetchReviews.mockResolvedValue({ reviews: [review], hasMore: false, ...over });

const show = async (count: number, average: number) =>
  render(await ProductReviews({ handle: "demo", summary: { count, average } }));

afterEach(() => vi.clearAllMocks());

it("shows and publishes the summary only when count and average match the complete list", async () => {
  page();
  for (const [count, average, expected] of [
    [17, 4.8, false],
    [1, 4, false],
    [1, 3, true],
  ] as const) {
    const { container, unmount } = await show(count, average);
    expect(container.innerHTML.includes('"aggregateRating"')).toBe(expected);
    expect(screen.queryByRole("img", { name: /stars from/ }) !== null).toBe(expected);
    unmount();
  }
});

it("never puts a count above an empty list", async () => {
  page({ reviews: [] });
  await show(17, 4.8);
  expect(screen.getByText("No reviews yet.")).toBeInTheDocument();
  expect(screen.queryByText(/17/)).not.toBeInTheDocument();
});

it("keeps the summary when it can't be checked: more pages, or no list", async () => {
  page({ hasMore: true });
  const { unmount } = await show(17, 4.8);
  expect(screen.getByRole("img", { name: /from 17 reviews/ })).toBeInTheDocument();
  unmount();
  fetchReviews.mockResolvedValue(null);
  await show(17, 4.8);
  expect(screen.getByRole("img", { name: /from 17 reviews/ })).toBeInTheDocument();
});

it("has no axe violations", async () => {
  page();
  const { container } = await show(1, 3);
  expect(await axe(container)).toHaveNoViolations();
});
