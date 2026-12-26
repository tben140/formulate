import { cacheLife } from "next/cache";

// Next excludes entries expiring in under five minutes from the static shell.
// Retry after one minute and bound fallback reuse to that five-minute minimum.
const failedRead = { stale: 30, revalidate: 60, expire: 300 } as const;

export const setStorefrontLifetime = (ok: boolean) => {
  if (ok) cacheLife("hours");
  else cacheLife(failedRead);
};
