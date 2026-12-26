import type { init as Init } from "@sentry/react-native";

/** ⚠️ What an app error report carries: no user, query, private id or log line. */
type Options = Parameters<typeof Init>[0];

const mockInit = jest.fn<void, [Options]>();
jest.mock("@sentry/react-native", () => ({
  init: mockInit,
  reactNavigationIntegration: () => ({ name: "ReactNavigation" }),
}));

const start = (): Options => {
  process.env.EXPO_PUBLIC_SENTRY_DSN = "https://key@sentry.test/1";
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("./sentry") as typeof import("./sentry")).initSentry();
  });
  return mockInit.mock.calls[0]![0];
};

afterEach(() => {
  delete process.env.EXPO_PUBLIC_SENTRY_DSN;
  mockInit.mockClear();
});

it("cleans the breadcrumbs the native layer adds just before sending", async () => {
  const event = await start().beforeSend?.(
    {
      type: undefined,
      user: { email: "a@b.co" },
      breadcrumbs: [
        { category: "console", message: "a@b.co" },
        {
          category: "http",
          data: {
            url: "https://shop.test/checkouts/cn/tok_1?key=k",
            "http.query": "key=k",
          },
        },
      ],
    },
    {},
  );
  expect(event).toEqual({
    type: undefined,
    breadcrumbs: [
      { category: "http", data: { url: "https://shop.test/checkouts/cn/[id]" } },
    ],
  });
});

it("drops console breadcrumbs and cleans the rest as they're recorded", () => {
  const { beforeBreadcrumb } = start();
  expect(beforeBreadcrumb?.({ category: "console" })).toBeNull();
  expect(beforeBreadcrumb?.({ category: "xhr", data: { url: "/a?b" } })).toEqual({
    category: "xhr",
    data: { url: "/a" },
  });
});
