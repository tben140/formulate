import { describe, expect, it } from "vitest";

import {
  DELETION_COPY,
  deletionFailureMessage,
  readDeletionResponse,
  type DeletionFailureReason,
} from "./account-deletion";

describe("readDeletionResponse", () => {
  it("says rate-limited on a 429, whatever the body", async () => {
    expect(await readDeletionResponse(new Response("{}", { status: 429 }))).toEqual({
      ok: false,
      reason: "rate-limited",
    });
  });

  it("passes the Worker's answer through", async () => {
    const preview = { ok: true, subscriptions: [], chargeToday: false };
    expect(await readDeletionResponse(Response.json(preview))).toEqual(preview);
    expect(
      await readDeletionResponse(
        Response.json({ ok: false, reason: "erasure" }, { status: 502 }),
      ),
    ).toEqual({ ok: false, reason: "erasure" });
  });

  it("calls anything else a network failure: no body, not JSON, or not an answer", async () => {
    for (const response of [
      new Response("<html>Bad gateway</html>", { status: 502 }),
      new Response("null"),
      Response.json({ message: "hello" }),
    ]) {
      expect(await readDeletionResponse(response)).toEqual({
        ok: false,
        reason: "network",
      });
    }
  });
});

describe("deletionFailureMessage", () => {
  const reasons: DeletionFailureReason[] = [
    "unauthorized",
    "unavailable",
    "not-configured",
    "not-confirmed",
    "subscriptions",
    "marketing",
    "erasure",
    "rejected",
    "rate-limited",
    "network",
  ];

  it("has words for every reason", () => {
    for (const reason of reasons) expect(deletionFailureMessage(reason)).toMatch(/\w/);
  });

  it("⚠️ says nothing was deleted only where that's true", () => {
    // Subscriptions are cancelled first: a later failure must not claim
    // nothing happened.
    for (const reason of ["marketing", "erasure"] as const) {
      expect(deletionFailureMessage(reason)).toMatch(/subscriptions are cancelled/);
      expect(deletionFailureMessage(reason)).not.toMatch(
        /nothing (has been|was) deleted/,
      );
    }
    expect(deletionFailureMessage("subscriptions")).toMatch(/nothing has been deleted/);
  });
});

describe("DELETION_COPY", () => {
  it("⚠️ doesn't promise an instant erasure", () => {
    expect(DELETION_COPY.whatHappens.join(" ")).toMatch(/six months/);
  });
});
