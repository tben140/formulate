import { waitFor } from "@testing-library/dom";
import { afterEach, expect, it, vi } from "vitest";

import "@theme/predictive-search";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps a late result closed until focus returns to the search field", async () => {
  const pending = Promise.withResolvers();
  const fetchResults = vi.fn(() => pending.promise);
  vi.stubGlobal("fetch", fetchResults);
  document.body.innerHTML = `
    <predictive-search>
      <input ref="input" aria-expanded="false">
      <div ref="list" hidden></div>
      <p ref="status"></p>
    </predictive-search>`;
  const input = document.querySelector("input");
  if (!input) throw new Error("Missing input");
  input.focus();
  input.value = "omega";
  input.dispatchEvent(new Event("input"));
  await waitFor(() => expect(fetchResults).toHaveBeenCalledOnce());
  input.blur();
  pending.resolve(
    new Response(
      '<div data-predictive-search-results><a role="option" href="/products/omega">Omega</a></div>',
    ),
  );
  await waitFor(() =>
    expect(document.querySelector('[role="option"]')).toBeInTheDocument(),
  );
  expect(input).toHaveAttribute("aria-expanded", "false");
  expect(document.querySelector('[ref="list"]')).not.toBeVisible();
  input.focus();
  expect(input).toHaveAttribute("aria-expanded", "true");
});
