import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PredictiveSearch } from "./predictive-search";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps a late result closed until focus returns to the search field", async () => {
  let respond!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  const fetchResults = vi.fn(() => pending);
  vi.stubGlobal("fetch", fetchResults);
  render(<PredictiveSearch id="search" defaultValue="" />);
  const input = screen.getByRole("combobox");
  input.focus();
  fireEvent.change(input, { target: { value: "omega" } });
  await waitFor(() => expect(fetchResults).toHaveBeenCalledOnce());
  await act(async () => {
    input.blur();
    respond(Response.json({ products: [{ handle: "omega", title: "Omega" }] }));
  });
  expect(screen.getByText("Omega")).not.toBeVisible();
  expect(input).toHaveAttribute("aria-expanded", "false");
  act(() => input.focus());
  expect(screen.getByRole("option")).toBeVisible();
});
