import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";

import { ProductReviews } from "./product-reviews";

const mockFetchNextPage = jest.fn();
let mockReviews: object;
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
  expect(screen.queryByText("Show more reviews")).toBeNull();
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
  await fireEvent.press(screen.getByText("Show more reviews"));
  await waitFor(() =>
    expect(announce).toHaveBeenLastCalledWith(
      "1 more review added, 2 shown. That's all of them.",
    ),
  );
  mockFetchNextPage.mockResolvedValueOnce({ isFetchNextPageError: true });
  await fireEvent.press(screen.getByText("Show more reviews"));
  await waitFor(() =>
    expect(announce).toHaveBeenLastCalledWith(
      "More reviews couldn't be loaded. Please try again.",
    ),
  );
});
