import { describe, expect, it } from "vitest";

import { jsonOrNull, readBounded } from "./body";

const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("https://api.example/subscribe", { method: "POST", body, headers });

/** A body that arrives in chunks, with no Content-Length to trust. */
const streamed = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  });

describe("readBounded", () => {
  it("reads a body within the limit", async () => {
    expect(await readBounded(post('{"email":"a@b.co"}'), 1024)).toBe(
      '{"email":"a@b.co"}',
    );
  });

  it("reads no body as empty", async () => {
    expect(await readBounded(new Request("https://api.example/"), 1024)).toBe("");
  });

  it("refuses up front when Content-Length is over the limit", async () => {
    expect(await readBounded(post("x", { "content-length": "5000" }), 1024)).toBeNull();
  });

  it("⚠️ refuses a streamed body that grows past the limit, whatever the header says", async () => {
    const request = new Request("https://api.example/", {
      method: "POST",
      body: streamed("a".repeat(600), "b".repeat(600)),
      // @ts-expect-error: Node needs this for a streamed request body.
      duplex: "half",
    });
    expect(await readBounded(request, 1024)).toBeNull();
  });

  it("joins chunks, including a multi-byte character split across them", async () => {
    const bytes = new TextEncoder().encode("£9");
    const request = new Request("https://api.example/", {
      method: "POST",
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, 1));
          controller.enqueue(bytes.slice(1));
          controller.close();
        },
      }),
      // @ts-expect-error: Node needs this for a streamed request body.
      duplex: "half",
    });
    expect(await readBounded(request, 1024)).toBe("£9");
  });
});

describe("jsonOrNull", () => {
  it("parses a JSON body", async () => {
    expect(await jsonOrNull(Response.json({ ok: true }))).toEqual({ ok: true });
  });

  it("is null for a body that isn't JSON, such as a proxy's error page", async () => {
    expect(await jsonOrNull(new Response("<html>Bad gateway</html>"))).toBeNull();
  });
});
