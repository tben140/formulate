import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

const nextPage = (count: number, hasMore: boolean) =>
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      json: () =>
        Promise.resolve({
          ok: true,
          hasMore,
          reviews: Array.from({ length: count }, (_, i) => ({ ...review, id: i + 2 })),
        }),
    }),
  );

const showMore = () =>
  userEvent.click(screen.getByRole("button", { name: "Show more reviews" }));

afterEach(() => {
  vi.restoreAllMocks();
  fetchReviews.mockReset();
  vi.unstubAllGlobals();
});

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

it("rechecks the summary once the last page is loaded", async () => {
  page({ hasMore: true });
  nextPage(2, false);
  for (const [average, kept] of [
    [4.8, false],
    [3, true],
  ] as const) {
    const { unmount } = await show(3, average);
    expect(screen.getByRole("img", { name: /from 3 reviews/ })).toBeInTheDocument();
    await showMore();
    expect(await screen.findAllByText("Does the job")).toHaveLength(3);
    expect(screen.queryByRole("img", { name: /from 3 reviews/ }) !== null).toBe(kept);
    unmount();
  }
});

it("announces what each page added, even when the button goes", async () => {
  page({ hasMore: true });
  for (const [count, hasMore, message] of [
    [2, true, "2 more reviews added, 3 shown."],
    [1, false, "1 more review added, 2 shown. That's all of them."],
    [0, false, "No reviews were added. That's all of them."],
  ] as const) {
    nextPage(count, hasMore);
    const { unmount } = await show(17, 4.8);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await showMore();
    expect(await screen.findByText(message)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button") !== null).toBe(hasMore);
    unmount();
  }
});

it("shows a review once when the next page repeats it", async () => {
  page({ reviews: [{ ...review, id: 2 }], hasMore: true });
  nextPage(2, false); // ids 2 and 3
  await show(2, 3);
  await showMore();
  expect(await screen.findByText(/^1 more review added, 2 shown/)).toBeInTheDocument();
  expect(screen.getAllByText("Does the job")).toHaveLength(2);
});

it("offers another try when the next page never answers", async () => {
  page({ hasMore: true });
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("timed out")));
        }),
    ),
  );
  await show(17, 4.8);
  await showMore();
  expect(screen.getByRole("button", { name: "Loading…" })).toBeInTheDocument();
  deadline.abort();
  expect(await screen.findByRole("alert")).toHaveTextContent("Please try again");
  expect(screen.getByRole("button", { name: "Show more reviews" })).toBeInTheDocument();
});

it("starts later pages again when a refresh changes page one", async () => {
  const product = () =>
    ProductReviews({ handle: "demo", summary: { count: 17, average: 4.8 } });
  page({ hasMore: true });
  nextPage(2, true); // ids 2 and 3
  const { rerender } = render(await product());
  await showMore();
  expect(await screen.findAllByText("Does the job")).toHaveLength(3);
  // Nothing changed: what the shopper loaded stays.
  rerender(await product());
  expect(screen.getAllByText("Does the job")).toHaveLength(3);
  // Review 1 was withdrawn, so review 2 moved up to page one.
  page({ reviews: [{ ...review, id: 2 }], hasMore: true });
  rerender(await product());
  expect(screen.getAllByText("Does the job")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Show more reviews" })).toBeInTheDocument();
});

it("has no axe violations", async () => {
  page();
  const { container } = await show(1, 3);
  expect(await axe(container)).toHaveNoViolations();
});
