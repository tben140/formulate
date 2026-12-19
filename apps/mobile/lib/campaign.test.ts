import { act, renderHook } from "@testing-library/react-native";

import { useActiveCampaign } from "./campaign";

let mockLoad: () => Promise<unknown>;
jest.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryFn }: { queryFn: typeof mockLoad }) => {
    mockLoad = queryFn;
    return { data: { metaobjects: { nodes: [] } } };
  },
}));
jest.mock("./storefront", () => ({
  storefront: {
    request: async () => ({
      ok: true,
      data: {
        metaobjects: {
          nodes: [
            {
              earlyAccessStartsAt: new Date(10000),
              startsAt: new Date(60000),
              endsAt: new Date(120000),
            },
          ],
        },
      },
    }),
  },
}));
jest.mock("@formulate/shopify", () => ({
  campaignNow: () => new Date(),
  toCampaign: (node: unknown) => node,
  activeCampaign: (_nodes: unknown, view: { now: Date }) => view.now.getTime(),
}));

test("a single fetch wakes the same screen at early access, start and expiry", async () => {
  jest.useFakeTimers({ now: 0 });
  try {
    const { result, unmount } = await renderHook(() => useActiveCampaign());
    await mockLoad();
    for (const time of [10000, 60000, 120000]) {
      await act(async () => {
        jest.advanceTimersByTime(time - Date.now());
      });
      expect(result.current).toBe(time);
    }
    await unmount();
  } finally {
    jest.useRealTimers();
  }
});
