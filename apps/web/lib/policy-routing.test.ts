import { NextRequest } from "next/server";
import { expect, it } from "vitest";

import { proxy } from "@/proxy";

it.each([
  ["privacy-policy", 200],
  ["privacy%2Dpolicy", 200],
  ["privacy%252Dpolicy", 404],
  ["privacy%2Fpolicy", 404],
  ["%ZZ", 404],
])("checks the policy segment %s after one decoding pass", (handle, status) => {
  const request = new NextRequest(`https://example.test/policies/${handle}`);
  expect(proxy(request).status).toBe(status);
});
