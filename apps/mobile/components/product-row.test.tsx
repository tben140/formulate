import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ProductRow } from "./product-row";

const mockAdd = jest.fn();
const mockOpenCart = jest.fn();
const mockTrackAdded = jest.fn();
jest.mock("../lib/use-cart", () => {
  const { useMutation } = jest.requireActual("@tanstack/react-query");
  return { useAddToCart: () => useMutation({ mutationFn: mockAdd }) };
});
jest.mock("../lib/track-added", () => ({
  trackAdded: (...args: unknown[]) => mockTrackAdded(...args),
}));
jest.mock("./cart-provider", () => ({ useCartUi: () => ({ openCart: mockOpenCart }) }));
jest.mock("./shop-image", () => ({ ShopImage: () => null }));
jest.mock("expo-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@formulate/shopify", () => ({
  ...jest.requireActual("@formulate/shopify"),
  cardOffer: () => ({ quickAddVariantId: "v1", subscribe: null }),
}));

const product = {
  handle: "creatine",
  title: "Creatine",
  priceRange: { minVariantPrice: { amount: "9.00", currencyCode: "GBP" } },
} as unknown as Parameters<typeof ProductRow>[0]["product"];

const add = async () => {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity } },
  });
  const view = await render(
    <QueryClientProvider client={client}>
      <ProductRow product={product} />
    </QueryClientProvider>,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Add to cart, Creatine" }));
  return view;
};

beforeEach(() => jest.clearAllMocks());

it("opens the cart and reports the add", async () => {
  mockAdd.mockResolvedValue({ cart: { id: "c" } });
  await add();
  await waitFor(() => expect(mockOpenCart).toHaveBeenCalledWith(undefined));
  expect(mockTrackAdded).toHaveBeenCalledWith(
    { id: "c" },
    { variantId: "v1", quantity: 1 },
  );
});

it("passes on a stock notice, and doesn't report an add it can't count", async () => {
  mockAdd.mockResolvedValue({ cart: { id: "c" }, notice: "That's all we have." });
  await add();
  await waitFor(() => expect(mockOpenCart).toHaveBeenCalledWith("That's all we have."));
  expect(mockTrackAdded).not.toHaveBeenCalled();
});

it("says why it failed, and offers another try", async () => {
  mockAdd.mockRejectedValue(new Error("Sold out."));
  await add();
  expect(await screen.findByRole("alert")).toHaveTextContent("Sold out.");
  expect(screen.getByRole("button", { name: "Try again, Creatine" })).toBeOnTheScreen();
  expect(mockOpenCart).not.toHaveBeenCalled();
});

it("⚠️ still reports the add when a filter removes the row first", async () => {
  let finish = (_: unknown) => {};
  mockAdd.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const view = await add();
  await view.unmount();
  finish({ cart: { id: "c" } });
  await waitFor(() => expect(mockTrackAdded).toHaveBeenCalledTimes(1));
  expect(mockOpenCart).toHaveBeenCalled();
});
