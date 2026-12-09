/**
 * A stand-in for `cookies()` from next/headers: a Map with the methods
 * lib/ calls. Use it with `vi.mock("next/headers", () => ({ cookies: async () => jar }))`.
 */
export const createCookieJar = (initial: Record<string, string> = {}) => {
  const values = new Map(Object.entries(initial));
  const options = new Map<string, unknown>();
  return {
    values,
    options,
    get: (name: string) =>
      values.has(name) ? { name, value: values.get(name) as string } : undefined,
    has: (name: string) => values.has(name),
    set: (name: string, value: string, opts?: unknown) => {
      values.set(name, value);
      options.set(name, opts);
    },
    delete: (name: string) => {
      values.delete(name);
    },
  };
};

export type CookieJar = ReturnType<typeof createCookieJar>;
