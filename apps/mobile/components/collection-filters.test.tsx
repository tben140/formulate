import { fireEvent, render, screen } from "@testing-library/react-native";

import { CollectionFilters } from "./collection-filters";

jest.mock("../lib/queries", () => ({
  COLLECTION_PAGE_SIZE: 24,
  useCollection: () => ({}),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));

const price = {
  id: "filter.v.price",
  type: "PRICE_RANGE",
  label: "Price",
  values: [
    {
      id: "price",
      label: "Price",
      count: 0,
      input: JSON.stringify({ price: { min: 0, max: 40 } }),
    },
  ],
};

const openFilters = async () => {
  const apply = jest.fn();
  await render(
    <CollectionFilters
      filters={[price]}
      productCount={4}
      query="after=xyz&sort_by=price-ascending"
      onChange={apply}
    />,
  );
  await fireEvent.press(screen.getByRole("button", { name: "Filter" }));
  return apply;
};
const edit = async (end: "from" | "to", text: string) =>
  fireEvent.changeText(screen.getByLabelText(`Price ${end}, pounds`), text);
const show = () => screen.getByRole("button", { name: "Show results" });

it("keeps pasted non-decimal amounts out of the applied query until corrected", async () => {
  const apply = await openFilters();
  await edit("from", "0x10");
  expect(screen.getByRole("alert")).toHaveTextContent(/minimum price/);
  expect(show()).toBeDisabled();
  await edit("from", "12.501");
  expect(show()).toBeDisabled();
  await edit("from", " 12.50 ");
  await edit("to", "1e3");
  expect(screen.getByRole("alert")).toHaveTextContent(/maximum price/);
  await fireEvent.press(show());
  expect(apply).not.toHaveBeenCalled();
  await edit("to", "20");
  expect(screen.queryByRole("alert")).toBeNull();
  await fireEvent.press(show());
  const params = new URLSearchParams(apply.mock.calls[0]?.[0]);
  expect(params.get("filter.v.price.gte")).toBe("12.50");
  expect(params.get("filter.v.price.lte")).toBe("20");
  expect(params.get("sort_by")).toBe("price-ascending");
  expect(params.has("after")).toBe(false);
});

it("clears an inverted range and still allows a zero upper bound", async () => {
  const apply = await openFilters();
  await edit("from", "15");
  await edit("to", "10");
  expect(show()).toBeDisabled();
  await fireEvent.press(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.queryByRole("alert")).toBeNull();
  await edit("to", "0");
  await fireEvent.press(show());
  expect(apply).toHaveBeenCalledWith("sort_by=price-ascending&filter.v.price.lte=0");
});
