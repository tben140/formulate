import { expect, it, vi } from "vitest";

import { changeSubscriptionAction } from "./subscription";

const change = vi.hoisted(() => vi.fn());
vi.mock("@/lib/customer-account", () => ({ customerTokensForAction: async () => ({}) }));
vi.mock("@/lib/recharge", () => ({ changeSubscription: change }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(path);
  },
}));

it.each([
  ["too-expensive", " feedback ", { reason: "too-expensive", comment: "feedback" }],
  ["unknown", " ", { reason: "other" }],
  ["", "", { reason: "other" }],
] as const)("allows cancellation with reason '%s'", async (reason, comment, expected) => {
  change.mockResolvedValueOnce({ ok: true });
  const form = new FormData();
  form.set("action", "cancel");
  form.set("subscriptionId", "42");
  form.set("reason", reason);
  form.set("comment", comment);
  await expect(changeSubscriptionAction(form)).rejects.toThrow(
    "/account/subscriptions/42?done=cancel",
  );
  expect(change).toHaveBeenLastCalledWith({}, 42, { action: "cancel", ...expected });
});
