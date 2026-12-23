import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

await import("@theme/collection-listing");

beforeEach(() => {
  document.body.innerHTML = `<div data-listing data-section-id="shop">
    <form action="/shop" data-listing-form data-invalid-price="Check price" data-reversed-price="Check range">
      <input aria-label="From" type="number" min="0" step="0.01" name="filter.v.price.gte">
      <input aria-label="To" type="number" min="0" step="0.01" name="filter.v.price.lte">
    </form><div data-listing-results>Original</div>
  </div>`;
});
afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

const response = (text) =>
  new Response(`<div data-listing><div data-listing-results>${text}</div></div>`);
const edit = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("rejects fractional pennies, exponents and reversed prices before fetching", async () => {
  const fetch = vi.fn(async () => response("Updated"));
  vi.stubGlobal("fetch", fetch);
  edit("From", "12.501");
  expect(screen.getByLabelText("From")).toBeInvalid();
  edit("From", "1e3");
  expect(screen.getByLabelText("From")).toBeInvalid();
  fireEvent.input(screen.getByLabelText("From"), { target: { value: "12.50" } });
  edit("To", "10");
  expect(screen.getByLabelText("To")).toBeInvalid();
  expect(fetch).not.toHaveBeenCalled();
  edit("To", "20");
  await screen.findByText("Updated");
  expect(location.search).toBe("?filter.v.price.gte=12.50&filter.v.price.lte=20");
});

it("keeps the latest results if an older request finishes last", async () => {
  const first = Promise.withResolvers();
  const fetch = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(response("Latest"));
  vi.stubGlobal("fetch", fetch);
  edit("To", "40");
  edit("To", "20");
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await screen.findByText("Latest");
  const stale = response("Stale");
  first.resolve(stale);
  await waitFor(() => expect(stale.bodyUsed).toBe(true));
  expect(screen.queryByText("Stale")).toBeNull();
  expect(location.search).toBe("?filter.v.price.lte=20");
});

it("leaves a new price edit intact before the field loses focus", async () => {
  const pending = Promise.withResolvers();
  const fetch = vi.fn().mockReturnValue(pending.promise);
  vi.stubGlobal("fetch", fetch);
  edit("To", "40");
  const input = screen.getByLabelText("To");
  fireEvent.input(input, { target: { value: "12.5" } });
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  pending.resolve(response("Stale"));
  await waitFor(() =>
    expect(document.querySelector("[data-listing]")).not.toHaveAttribute("aria-busy"),
  );
  expect(input).toHaveValue(12.5);
  expect(screen.getByText("Original")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps live price and sort edits together and leaves focus outside the listing", async () => {
  const panel = screen.getByLabelText("From").form;
  panel.className = "listing__form";
  panel.insertAdjacentHTML(
    "beforeend",
    '<input type="hidden" name="sort_by" value="old">',
  );
  panel.insertAdjacentHTML(
    "afterend",
    `<form data-listing-form action="/shop">
    <input type="hidden" name="filter.v.price.lte" value="99">
    <select aria-label="Sort" name="sort_by"><option value="">Featured</option><option value="price-ascending">Price</option></select>
  </form>`,
  );
  document.body.insertAdjacentHTML("beforeend", "<button>Continue</button>");
  const pending = Promise.withResolvers();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response("Old"))
    .mockReturnValueOnce(pending.promise);
  vi.stubGlobal("fetch", fetch);
  edit("To", "25");
  screen.getByLabelText("Sort").focus();
  edit("Sort", "price-ascending");
  const outside = screen.getByRole("button", { name: "Continue" });
  outside.focus();
  pending.resolve(response("New"));
  await screen.findByText("New");
  expect(location.search).toBe("?filter.v.price.lte=25&sort_by=price-ascending");
  expect(outside).toHaveFocus();
});
