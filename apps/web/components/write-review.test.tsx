import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "jest-axe";
import { beforeEach, expect, it, vi } from "vitest";

const { submitReview } = vi.hoisted(() => ({ submitReview: vi.fn() }));
vi.mock("@/app/actions/reviews", () => ({ submitReview }));

const { WriteReview } = await import("./write-review");

const values = { rating: "4", name: "Sam", title: "", body: "Mixes well." };
const failed = { status: "error", message: "Sign in first.", values, signIn: "#in" };
const details = () => document.querySelector("details")!;

const show = () =>
  render(<WriteReview productId="p1" productTitle="Whey" path="/products/whey" />);

const fillAndSend = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByText("Write a review"));
  await user.click(screen.getByRole("radio", { name: "4 stars" }));
  await user.type(screen.getByLabelText("Name"), "Sam");
  await user.type(screen.getByLabelText("Review"), "Mixes well.");
  await user.click(screen.getByRole("button", { name: "Send review" }));
  return user;
};

beforeEach(() => {
  sessionStorage.clear();
  submitReview.mockReset();
});

it("opens again after every failure, even if closed while sending", async () => {
  submitReview.mockImplementation(async () => ({ ...failed }));
  show();
  const user = await fillAndSend();
  expect(await screen.findByText(/Sign in first/)).toBeInTheDocument();
  await waitFor(() => expect(details().open).toBe(true));

  let finish: (state: object) => void = () => {};
  submitReview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  await user.click(screen.getByRole("button", { name: "Send review" }));
  details().open = false;
  finish({ ...failed, message: "Still no." });
  expect(await screen.findByText(/Still no/)).toBeInTheDocument();
  await waitFor(() => expect(details().open).toBe(true));
});

it("brings the draft back, rating included, after signing in", async () => {
  submitReview.mockResolvedValueOnce(failed);
  const { unmount } = show();
  const user = await fillAndSend();
  const signIn = await screen.findByRole("link", { name: "Sign in" });
  expect(signIn).not.toHaveAttribute("target");
  await user.click(signIn);
  unmount();

  const { container } = show();
  expect(await screen.findByDisplayValue("Mixes well.")).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "4 stars" })).toBeChecked();
  expect(await axe(container)).toHaveNoViolations();
});

it("⚠️ signs in from a new tab while sending, so the answer isn't lost", async () => {
  submitReview.mockResolvedValueOnce(failed);
  show();
  const user = await fillAndSend();
  await screen.findByRole("link", { name: "Sign in" });
  let finish: (state: object) => void = () => {};
  submitReview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  await user.click(screen.getByRole("button", { name: "Send review" }));
  const signIn = screen.getByRole("link", { name: "Sign in (opens in a new tab)" });
  await user.click(signIn);
  expect(signIn).toHaveAttribute("target", "_blank");
  expect(sessionStorage.length).toBe(0);
  finish({ status: "sent" });
  expect(await screen.findByText(/your review has been sent/)).toBeInTheDocument();
});

it("signs in from a new tab when the draft can't be saved, keeping this form", async () => {
  submitReview.mockResolvedValue(failed);
  show();
  const user = await fillAndSend();
  const signIn = await screen.findByRole("link", { name: "Sign in" });
  const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  await user.click(signIn);
  blocked.mockRestore();
  expect(signIn).toHaveAttribute("target", "_blank");
  expect(screen.getByLabelText("Review")).toHaveValue("Mixes well.");

  // Saved the next time: back to this tab.
  await user.click(signIn);
  expect(signIn).not.toHaveAttribute("target");
});

it("drops the draft once the review is sent, after signing in from another tab", async () => {
  submitReview.mockResolvedValueOnce(failed);
  const { unmount } = show();
  const user = await fillAndSend();
  // Followed in a new tab, so this one keeps its form and a stored draft.
  await user.click(await screen.findByRole("link", { name: "Sign in" }));
  expect(sessionStorage.length).toBe(1);

  submitReview.mockResolvedValueOnce({ status: "sent" });
  await user.click(screen.getByRole("button", { name: "Send review" }));
  expect(await screen.findByText(/your review has been sent/)).toBeInTheDocument();
  expect(sessionStorage.length).toBe(0);
  unmount();

  show();
  expect(details().open).toBe(false);
});

it("replaces the last error while sending again, so a repeat is announced", async () => {
  submitReview.mockResolvedValueOnce(failed);
  show();
  const user = await fillAndSend();
  const message = await screen.findByText(/Sign in first/);
  let finish: (state: object) => void = () => {};
  submitReview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  await user.click(screen.getByRole("button", { name: "Send review" }));
  expect(message).toHaveTextContent("Sending your review… Sign in");
  finish({ ...failed });
  await waitFor(() => expect(message).toHaveTextContent("Sign in first."));
});
