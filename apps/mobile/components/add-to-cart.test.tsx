import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { usePurchase } from "../lib/use-purchase";
import { productFixture, SEED_PLAN, SUBSCRIBE_PLAN } from "../test/fixtures/product";

import { AddToCart } from "./add-to-cart";

const mockAdd = jest.fn();

jest.mock("../lib/use-cart", () => {
  const { useMutation } = jest.requireActual("@tanstack/react-query");
  return { useAddToCart: () => useMutation({ mutationFn: mockAdd }) };
});
jest.mock("../lib/klaviyo", () => ({ trackEvent: jest.fn() }));
jest.mock("../lib/product-analytics", () => ({ analytics: () => null }));
jest.mock("../lib/site", () => ({ SITE_ORIGIN: "https://www.example.co.uk" }));
// Express checkout needs the native Checkout Sheet Kit; not under test here.
jest.mock("../lib/checkout", () => ({ ExpressCheckout: () => null }));

const Harness = ({ onAdded }: { onAdded: () => void }) => {
  const purchase = usePurchase(productFixture);
  return <AddToCart product={productFixture} purchase={purchase} onAdded={onAdded} />;
};

const renderForm = async (onAdded = jest.fn()) => {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false, gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <Harness onAdded={onAdded} />
    </QueryClientProvider>,
  );
  return onAdded;
};

const cart = { id: "c", lines: { nodes: [] } };

beforeEach(() => mockAdd.mockReset());

describe("AddToCart (app)", () => {
  it("starts on the in-stock strength, one-time, and says the sold-out one is sold out", async () => {
    await renderForm();
    expect(screen.getByRole("radio", { name: "375 mg" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "200 mg, sold out" })).not.toBeChecked();
    expect(
      screen.getByRole("radio", { name: /^One-time purchase\. £24\.95\./ }),
    ).toBeChecked();
  });

  it("⚠️ never offers a plan no app manages", async () => {
    await renderForm();
    expect(screen.queryByText("Seed plan nobody manages")).toBeNull();
  });

  it("adds the chosen variant with its plan, then opens the cart", async () => {
    mockAdd.mockResolvedValue({ cart });
    const onAdded = await renderForm();
    await fireEvent.press(screen.getByRole("radio", { name: /^Deliver every 30 days/ }));
    // The button names the deal once a plan is chosen.
    await fireEvent.press(
      screen.getByRole("button", { name: /^Subscribe( and save \d+%)? – £21\.21$/ }),
    );
    expect(mockAdd.mock.calls[0][0]).toEqual({
      merchandiseId: "gid://shopify/ProductVariant/12",
      giftId: null,
      quantity: 1,
      sellingPlanId: SUBSCRIBE_PLAN,
    });
    expect(mockAdd.mock.calls[0][0].sellingPlanId).not.toBe(SEED_PLAN);
    expect(onAdded).toHaveBeenCalled();
  });

  it("can't add the sold-out strength", async () => {
    await renderForm();
    await fireEvent.press(screen.getByRole("radio", { name: "200 mg, sold out" }));
    const button = screen.getByRole("button", { name: "Sold out" });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it("shows the shopper-facing reason when the add fails", async () => {
    mockAdd.mockRejectedValue(new Error("Only 2 left in stock."));
    await renderForm();
    await fireEvent.press(screen.getByRole("button", { name: /^Add to cart – / }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only 2 left in stock.");
  });

  it("says when fewer were added than asked for, without calling it a plain success", async () => {
    mockAdd.mockResolvedValue({ cart, notice: "Only 1 was added: that's all we have." });
    await renderForm();
    await fireEvent.press(screen.getByRole("button", { name: /^Add to cart – / }));
    expect(
      await screen.findByText("Only 1 was added: that's all we have."),
    ).toBeOnTheScreen();
  });

  it("hands the cart, which covers this screen, every notice", async () => {
    mockAdd.mockResolvedValue({ cart, notice: "Only 1.", giftNotice: "No gift." });
    const onAdded = await renderForm();
    await fireEvent.press(screen.getByRole("button", { name: /^Add to cart – / }));
    expect(onAdded).toHaveBeenCalledWith("Only 1. No gift.");
  });

  describe("with a free gift set on the product", () => {
    const freeGift = {
      reference: {
        id: "gid://shopify/ProductVariant/9",
        availableForSale: true,
        product: { title: "Shaker" },
      },
    };
    const GiftHarness = () => {
      const product = { ...productFixture, freeGift } as typeof productFixture;
      return (
        <AddToCart
          product={product}
          purchase={usePurchase(product)}
          onAdded={jest.fn()}
        />
      );
    };
    const renderGift = () =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <GiftHarness />
        </QueryClientProvider>,
      );
    const original = process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED;
    beforeEach(() => {
      delete process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED;
    });
    afterAll(() => {
      if (original === undefined) delete process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED;
      else process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED = original;
    });

    it("⚠️ doesn't offer it until the store's checkout is verified", async () => {
      await renderGift();
      expect(screen.queryByLabelText(/Shaker/)).toBeNull();
    });

    it("offers it once verified", async () => {
      process.env.EXPO_PUBLIC_GIFT_CHECKOUT_VERIFIED = "true";
      await renderGift();
      expect(screen.getByLabelText(/Free Shaker with this product/)).toBeTruthy();
    });
  });
});
