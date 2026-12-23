import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { useEffect } from "react";
import { AccessibilityInfo } from "react-native";

import { ProductReviews } from "./product-reviews";

const mockFetchNextPage = jest.fn();
let mockReviews: object;
// Focus arrives on mount; `mockBlur` is what leaving the screen runs.
let mockBlur: (() => void) | undefined;
const mockUseEffect = useEffect;
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => (() => void) | undefined) =>
    mockUseEffect(() => {
      mockBlur = effect();
      return mockBlur;
    }, [effect]),
}));
jest.mock("../lib/reviews", () => ({ useReviews: () => mockReviews }));

const review = {
  id: 1,
  rating: 5,
  title: null,
  body: "Mixes well.",
  author: "Sam T.",
  createdAt: "",
  verifiedBuyer: true,
  pictures: ["https://example.com/a.jpg"],
  sample: false,
};
const page = (id: number, hasMore: boolean) => ({
  reviews: [{ ...review, id }],
  page: id,
  hasMore,
});
const state = (over: object) => ({
  data: { pages: [page(1, true)] },
  isPending: false,
  isError: false,
  hasNextPage: true,
  isFetchingNextPage: false,
  isFetchNextPageError: false,
  fetchNextPage: mockFetchNextPage,
  ...over,
});
const summary = { average: 5, count: 1001 };
let announce: jest.SpyInstance;

beforeEach(() => {
  mockFetchNextPage.mockReset();
  announce = jest
    .spyOn(AccessibilityInfo, "announceForAccessibility")
    .mockImplementation(() => {});
});

it("keeps the summary when the page limit ends loading early", async () => {
  mockReviews = state({ hasNextPage: false });
  await render(<ProductReviews handle="whey" summary={summary} />);
  expect(screen.getByLabelText("5 out of 5 stars from 1001 reviews")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show more reviews" })).toBeNull();
});

it("puts review photos in the screen reader's order", async () => {
  mockReviews = state({});
  await render(<ProductReviews handle="whey" summary={null} />);
  expect(screen.getByLabelText("From Sam T.'s review, 1 of 1").props.accessible).toBe(
    true,
  );
});

it("announces added reviews, and a failure", async () => {
  mockReviews = state({});
  await render(<ProductReviews handle="whey" summary={null} />);
  mockFetchNextPage.mockResolvedValueOnce({
    data: { pages: [page(1, true), page(2, false)] },
    isFetchNextPageError: false,
  });
  await fireEvent.press(screen.getByRole("button", { name: "Show more reviews" }));
  await waitFor(() =>
    expect(announce).toHaveBeenLastCalledWith(
      "1 more review added, 2 shown. That's all of them.",
    ),
  );
  mockFetchNextPage.mockResolvedValueOnce({ isFetchNextPageError: true });
  await fireEvent.press(screen.getByRole("button", { name: "Show more reviews" }));
  await waitFor(() =>
    expect(announce).toHaveBeenLastCalledWith(
      "More reviews couldn't be loaded. Please try again.",
    ),
  );
});

it("announces a first page that failed", async () => {
  mockReviews = {
    isPending: false,
    isError: true,
    fetchStatus: "idle",
    refetch: jest.fn(),
  };
  await render(<ProductReviews handle="whey" summary={null} />);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith("Reviews couldn't be loaded.");
});

it("stays silent about a request that ends after the shopper left the screen", async () => {
  mockReviews = state({});
  const { rerender } = await render(<ProductReviews handle="whey" summary={null} />);
  const button = () => screen.getByRole("button", { name: "Show more reviews" });
  for (const result of [
    { data: { pages: [page(1, true), page(2, false)] }, isFetchNextPageError: false },
    { isFetchNextPageError: true },
  ]) {
    mockFetchNextPage.mockImplementationOnce(async () => {
      mockBlur?.();
      return result;
    });
    await fireEvent.press(button());
  }
  mockReviews = { isPending: false, isError: true, fetchStatus: "idle" };
  await rerender(<ProductReviews handle="whey" summary={null} />);
  expect(mockFetchNextPage).toHaveBeenCalledTimes(2);
  expect(announce).not.toHaveBeenCalled();
});

it("shows a review once when two pages repeat it", async () => {
  mockReviews = state({ data: { pages: [page(1, true), page(1, true)] } });
  await render(<ProductReviews handle="whey" summary={null} />);
  expect(screen.getAllByText("Mixes well.")).toHaveLength(1);
});

it("doesn't say there are no reviews when the page limit stopped the search", async () => {
  const empty = { reviews: [], page: 100, hasMore: true };
  mockReviews = state({ data: { pages: [empty] }, hasNextPage: false });
  await render(<ProductReviews handle="whey" summary={null} />);
  expect(screen.queryByText("No reviews yet.")).toBeNull();
  expect(screen.getByText("There are no reviews to show here.")).toBeTruthy();
});
