import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { AutoSubmitForm } from "./auto-submit-form";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

it("waits for committed prices and rejects invalid bounds before routing", () => {
  render(
    <AutoSubmitForm action="/shop" applied="">
      <input
        aria-label="From"
        type="number"
        name="filter.v.price.gte"
        min="0"
        step="0.01"
      />
      <input
        aria-label="To"
        type="number"
        name="filter.v.price.lte"
        min="0"
        step="0.01"
      />
    </AutoSubmitForm>,
  );
  const from = screen.getByLabelText("From");
  const to = screen.getByLabelText("To");
  fireEvent.input(from, { target: { value: "1" } });
  expect(replace).not.toHaveBeenCalled();
  for (const value of ["12.501", "1e3", "-1"]) {
    fireEvent.change(from, { target: { value } });
    expect(from).toBeInvalid();
  }
  fireEvent.input(from, { target: { value: "12.50" } });
  fireEvent.change(to, { target: { value: "5" } });
  expect(to).toBeInvalid();
  expect(replace).not.toHaveBeenCalled();
  fireEvent.change(to, { target: { value: "20" } });
  expect(replace).toHaveBeenCalledExactlyOnceWith(
    "/shop?filter.v.price.gte=12.50&filter.v.price.lte=20",
    { scroll: false },
  );
});

it("combines live filters and sorting before either navigation has finished", () => {
  render(
    <div data-product-listing>
      <aside id="filters">
        <AutoSubmitForm action="/shop" applied="">
          <input type="hidden" name="sort_by" value="price-descending" />
          <input type="checkbox" name="filter.p.tag" value="Tea" aria-label="Tea" />
          <input type="checkbox" name="filter.p.tag" value="Coffee" aria-label="Coffee" />
        </AutoSubmitForm>
      </aside>
      <AutoSubmitForm action="/shop" applied="">
        <input type="hidden" name="filter.p.tag" value="Old" />
        <select aria-label="Sort" name="sort_by" defaultValue="price-descending">
          <option value="">Featured</option>
          <option value="price-descending">Price</option>
        </select>
      </AutoSubmitForm>
    </div>,
  );
  fireEvent.click(screen.getByLabelText("Tea"));
  fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "" } });
  expect(replace).toHaveBeenLastCalledWith("/shop?filter.p.tag=Tea", { scroll: false });
  fireEvent.click(screen.getByLabelText("Coffee"));
  expect(replace).toHaveBeenLastCalledWith("/shop?filter.p.tag=Tea&filter.p.tag=Coffee", {
    scroll: false,
  });
});

it("forgets a filter removed elsewhere, and keeps focus where it was", async () => {
  const listing = (applied: readonly string[], sort: string) => (
    <div data-product-listing>
      <aside id="filters">
        <AutoSubmitForm action="/shop" applied={[...applied, sort].join()}>
          {["Tea", "Coffee"].map((tag) => (
            <input
              key={tag}
              type="checkbox"
              name="filter.p.tag"
              value={tag}
              aria-label={tag}
              defaultChecked={applied.includes(tag)}
            />
          ))}
          <input
            aria-label="From"
            type="number"
            name="filter.v.price.gte"
            defaultValue=""
          />
        </AutoSubmitForm>
      </aside>
      <AutoSubmitForm action="/shop" applied={[...applied, sort].join()}>
        <select aria-label="Sort" name="sort_by" defaultValue={sort} data-applied={sort}>
          <option value="">Featured</option>
          <option value="price-descending">Price</option>
        </select>
      </AutoSubmitForm>
    </div>
  );
  const user = userEvent.setup();
  const { rerender } = render(listing([], ""));
  const tea = screen.getByLabelText("Tea");
  await user.click(tea);
  await user.selectOptions(screen.getByLabelText("Sort"), "price-descending");
  tea.focus();
  rerender(listing(["Tea"], "price-descending"));
  expect(tea).toBeChecked();
  expect(tea).toHaveFocus();

  // Its chip, or "Clear all": a link, not this form.
  rerender(listing([], ""));
  expect(tea).not.toBeChecked();
  expect(screen.getByLabelText("Sort")).toHaveValue("");
  await user.click(screen.getByLabelText("Coffee"));
  expect(replace).toHaveBeenLastCalledWith("/shop?filter.p.tag=Coffee", {
    scroll: false,
  });
});

it("keeps a price being typed when an earlier choice lands", async () => {
  const listing = (applied: string, from = "") => (
    <AutoSubmitForm action="/shop" applied={applied}>
      <input
        type="checkbox"
        name="filter.p.tag"
        value="Tea"
        aria-label="Tea"
        defaultChecked={applied.startsWith("Tea")}
      />
      <input
        aria-label="From"
        type="number"
        step="0.01"
        name="filter.v.price.gte"
        defaultValue={from}
      />
    </AutoSubmitForm>
  );
  const user = userEvent.setup();
  const { rerender } = render(listing(""));
  await user.click(screen.getByLabelText("Tea"));
  const from = screen.getByLabelText("From");
  await user.type(from, "12.5");
  rerender(listing("Tea"));
  expect(from).toHaveValue(12.5);

  // Applied, then removed by its chip: back to what the page shows.
  await user.tab();
  expect(replace).toHaveBeenLastCalledWith(
    "/shop?filter.p.tag=Tea&filter.v.price.gte=12.5",
    { scroll: false },
  );
  rerender(listing("Tea,12.5", "12.5"));
  rerender(listing("Tea"));
  expect(from).toHaveValue(null);
});

it("⚠️ keeps refused prices to put right when an earlier choice lands", () => {
  const listing = (applied: string) => (
    <AutoSubmitForm action="/shop" applied={applied}>
      <input aria-label="From" type="number" name="filter.v.price.gte" />
      <input aria-label="To" type="number" name="filter.v.price.lte" />
    </AutoSubmitForm>
  );
  const { rerender } = render(listing(""));
  const from = screen.getByLabelText("From");
  const to = screen.getByLabelText("To");
  fireEvent.input(from, { target: { value: "30" } });
  fireEvent.input(to, { target: { value: "20" } });
  fireEvent.change(to);
  expect(to).toBeInvalid();
  // As the browser does when it reports the error.
  to.focus();

  rerender(listing("Tea"));
  expect(from).toHaveValue(30);
  expect(to).toHaveValue(20);
  expect(to).toBeInvalid();

  // Moved on to a chip: the page's prices are the ones that count.
  to.blur();
  rerender(listing(""));
  expect(from).toHaveValue(null);
  expect(to).toHaveValue(null);
  expect(to).toBeValid();
});

it("forgets a price's error when the price is cleared elsewhere", () => {
  const listing = (applied: string) => (
    <AutoSubmitForm action="/shop" applied={applied}>
      <input aria-label="From" type="number" step="0.01" name="filter.v.price.gte" />
    </AutoSubmitForm>
  );
  const { rerender } = render(listing("Tea"));
  const from = screen.getByLabelText("From");
  fireEvent.change(from, { target: { value: "12.501" } });
  expect(from).toBeInvalid();
  rerender(listing(""));
  expect(from).toHaveValue(null);
  expect(from).toBeValid();
});

it("keeps what a shopper chose before the page's JavaScript ran", () => {
  const form = (
    <AutoSubmitForm action="/shop" applied="">
      <input type="checkbox" name="filter.p.tag" value="Tea" aria-label="Tea" />
      <input aria-label="From" type="number" step="0.01" name="filter.v.price.gte" />
    </AutoSubmitForm>
  );
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(form);
  const tea = screen.getByLabelText<HTMLInputElement>("Tea");
  const from = screen.getByLabelText<HTMLInputElement>("From");
  tea.checked = true;
  from.value = "12.50";
  render(form, { container, hydrate: true });
  expect(screen.getByLabelText("Tea")).toBe(tea);
  expect(tea).toBeChecked();
  expect(from).toHaveValue(12.5);
});
