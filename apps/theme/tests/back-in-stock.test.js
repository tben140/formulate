import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

await import("@theme/back-in-stock");

const mount = () => {
  document.body.innerHTML = `
    <back-in-stock hidden data-public-key="Pk_Test" data-variant-id="11"
      data-product-title="Magnesium Glycinate"
      data-hint-template="One email when %ITEM% is back in stock."
      data-error-empty="Enter your email address."
      data-error-invalid="That doesn't look like an email address."
      data-error-unavailable="Restock alerts aren't available."
      data-error-failed="Something went wrong at our end."
      data-error-network="We couldn't reach our email service."
      data-label-success="We'll email you when it's back.">
      <form hidden novalidate>
        <label for="b">Email me when it's back</label>
        <p ref="hint"></p>
        <input id="b" ref="input" type="email">
        <button ref="submit" type="submit">Notify me</button>
        <p ref="message" role="status"></p>
      </form>
    </back-in-stock>`;
  return /** @type {HTMLElement} */ (document.querySelector("back-in-stock"));
};

const variantChange = (detail) =>
  document.dispatchEvent(new CustomEvent("product-form:variant-change", { detail }));

afterEach(() => vi.unstubAllGlobals());

describe("<back-in-stock>", () => {
  it("shows only for a sold-out variant, and names it", () => {
    const element = mount();
    variantChange({ id: 12, title: "375 mg", available: true });
    expect(element).not.toBeVisible();
    variantChange({ id: 11, title: "200 mg / 30 days", available: false });
    expect(element).toBeVisible();
    variantChange({ id: 13, title: "200 mg / 90 days", available: false });
    expect(
      screen.getByText(/One email when Magnesium Glycinate, 200 mg \/ 90 days is back/),
    ).toBeInTheDocument();
  });

  it("asks Klaviyo about the variant on screen, in its catalogue id format", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 202 })),
    );
    const user = userEvent.setup();
    mount();
    variantChange({ id: 13, title: "200 mg / 90 days", available: false });
    await user.type(
      screen.getByLabelText("Email me when it's back"),
      "sam.taylor@gmail.com",
    );
    await user.click(screen.getByRole("button", { name: "Notify me" }));
    const body = JSON.parse(/** @type {any} */ (vi.mocked(fetch).mock.calls[0])[1].body);
    expect(body.data.relationships.variant.data.id).toBe("$shopify:::$default:::13");
    expect(body.data.attributes.channels).toEqual(["EMAIL"]);
    expect(screen.getByRole("status")).toHaveTextContent(
      "We'll email you when it's back.",
    );
  });

  it("drops a late answer about a variant the shopper has moved away from", async () => {
    /** @type {(value: Response) => void} */
    let finish = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise((resolve) => (finish = resolve))),
    );
    const user = userEvent.setup();
    mount();
    variantChange({ id: 11, title: "200 mg / 30 days", available: false });
    await user.type(
      screen.getByLabelText("Email me when it's back"),
      "sam.taylor@gmail.com",
    );
    await user.click(screen.getByRole("button", { name: "Notify me" }));
    variantChange({ id: 13, title: "200 mg / 90 days", available: false });
    finish(new Response(null, { status: 202 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});
