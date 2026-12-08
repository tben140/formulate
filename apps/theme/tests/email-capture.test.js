import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

await import("@theme/email-capture");

const mount = ({ publicKey = "Pk_Test", listId = "L1" } = {}) => {
  document.body.innerHTML = `
    <email-capture data-public-key="${publicKey}" data-list-id="${listId}"
      data-error-empty="Enter your email address."
      data-error-invalid="That doesn't look like an email address."
      data-error-unavailable="Sign-up isn't available."
      data-error-failed="Something went wrong at our end."
      data-error-network="We couldn't reach our email service."
      data-label-success="You're on the list." data-label-pending="Signing up…">
      <form novalidate>
        <label for="e">Get restock news</label>
        <input id="e" ref="input" type="email">
        <button ref="submit" type="submit">Sign up</button>
        <p ref="message" role="status"></p>
      </form>
    </email-capture>`;
};

const respond = (/** @type {Response | Error} */ result) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    }),
  );

const submit = async (email) => {
  const user = userEvent.setup();
  if (email) await user.type(screen.getByLabelText("Get restock news"), email);
  await user.click(screen.getByRole("button", { name: "Sign up" }));
};

afterEach(() => {
  vi.unstubAllGlobals();
  delete window._learnq;
});

describe("<email-capture>", () => {
  it("checks the address before sending anything", async () => {
    respond(new Response(null, { status: 202 }));
    mount();
    await submit("");
    expect(screen.getByRole("status")).toHaveTextContent("Enter your email address.");
    await submit("sam@nowhere");
    expect(screen.getByRole("status")).toHaveTextContent("doesn't look like an email");
    expect(screen.getByLabelText("Get restock news")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says sign-up is unavailable when the theme setting has no Klaviyo key", async () => {
    respond(new Response(null, { status: 202 }));
    mount({ publicKey: "" });
    await submit("sam.taylor@gmail.com");
    expect(screen.getByRole("status")).toHaveTextContent("Sign-up isn't available.");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("subscribes with explicit marketing consent to the configured list", async () => {
    respond(new Response(null, { status: 202 }));
    mount();
    await submit("sam.taylor@gmail.com");
    const [url, init] = /** @type {any} */ (vi.mocked(fetch).mock.calls[0]);
    expect(url).toContain("company_id=Pk_Test");
    const body = JSON.parse(init.body);
    expect(body.data.attributes.profile.data.attributes).toEqual({
      email: "sam.taylor@gmail.com",
      subscriptions: { email: { marketing: { consent: "SUBSCRIBED" } } },
    });
    expect(body.data.relationships.list.data.id).toBe("L1");
    expect(screen.getByRole("status")).toHaveTextContent("You're on the list.");
    expect(screen.getByLabelText("Get restock news")).toHaveValue("");
  });

  it("explains a rejection and a network failure differently", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    respond(new Response('{"errors":[]}', { status: 400 }));
    mount();
    await submit("sam.taylor@gmail.com");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Something went wrong at our end.",
    );

    respond(new TypeError("Failed to fetch"));
    await submit("");
    expect(screen.getByRole("status")).toHaveTextContent(
      "We couldn't reach our email service.",
    );
    expect(screen.getByRole("button", { name: "Sign up" })).toBeEnabled();
  });

  it("clears an error as soon as the shopper edits the address", async () => {
    const user = userEvent.setup();
    mount();
    await submit("");
    await user.type(screen.getByLabelText("Get restock news"), "s");
    expect(screen.getByRole("status")).toHaveTextContent("");
    expect(screen.getByLabelText("Get restock news")).not.toHaveAttribute("aria-invalid");
  });
});
