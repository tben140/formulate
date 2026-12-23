import type * as SentryNext from "@sentry/nextjs";

import { sentryOptions } from "@/lib/sentry";

type SentryModule = typeof SentryNext;

/**
 * Sentry in the browser, loaded after the page has finished loading.
 *
 * The SDK is about 57 KB of gzipped JavaScript. Imported up front it sat on
 * every page's critical path (home page JS 204 KB → 261 KB), so instead it's a
 * separate chunk fetched once the browser is idle. Errors raised before then
 * are queued and sent when it arrives, so nothing early is lost.
 */
let sentry: SentryModule | undefined;
let loading: Promise<SentryModule | undefined> | undefined;

/**
 * Errors waiting for the SDK. Only the first few: if its chunk can never load,
 * a page that keeps failing mustn't fill the tab's memory, and the earliest
 * errors say the most about what went wrong.
 */
const MAX_QUEUED = 10;
const queued: unknown[] = [];
const enqueue = (error: unknown) => {
  if (queued.length < MAX_QUEUED) queued.push(error);
};

const load = (): Promise<SentryModule | undefined> => {
  if (!sentryOptions.enabled) return Promise.resolve(undefined);
  loading ??= import("@sentry/nextjs").then(
    (module) => {
      module.init(sentryOptions);
      sentry = module;
      for (const error of queued.splice(0)) module.captureException(error);
      return module;
    },
    () => {
      // A failed chunk load (offline, a deploy mid-visit) mustn't be final:
      // forget it, so the next report tries again.
      loading = undefined;
      return undefined;
    },
  );
  return loading;
};

/** Reports an error, loading Sentry first if it isn't in yet. */
export const reportError = (error: unknown) => {
  if (!sentryOptions.enabled) return;
  if (sentry) {
    sentry.captureException(error);
    return;
  }
  enqueue(error);
  void load();
};

/** The current Sentry module, once loaded. */
export const loadedSentry = () => sentry;

/**
 * Catches uncaught errors and rejections until the SDK takes over (its own
 * handlers replace these once it has loaded), then loads it when idle.
 */
export const startSentry = () => {
  if (!sentryOptions.enabled || typeof window === "undefined") return;
  // Set once a scheduled load has failed: from then on, the next error tries
  // again. Not before, or an early error would load the SDK during page load.
  let retry = false;
  const early = (event: ErrorEvent | PromiseRejectionEvent) => {
    if (sentry) return;
    enqueue("reason" in event ? event.reason : (event.error ?? event.message));
    if (retry) begin();
  };
  window.addEventListener("error", early);
  window.addEventListener("unhandledrejection", early);
  const begin = () => {
    retry = false;
    void load().then((module) => {
      // Keep catching early errors until the SDK has actually loaded; after
      // a failed load they're queued for the next attempt.
      if (!module) {
        retry = true;
        return;
      }
      window.removeEventListener("error", early);
      window.removeEventListener("unhandledrejection", early);
    });
  };
  const idle = () =>
    "requestIdleCallback" in window
      ? window.requestIdleCallback(begin)
      : setTimeout(begin, 1);
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
};
