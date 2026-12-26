/**
 * Lighthouse CI for the web storefront (SHO-23).
 *
 * Run by .github/workflows/lighthouse-web.yml against a build served on the
 * runner for pull requests, against every Vercel deployment, and weekly against
 * production. Runnable locally against any build:
 *
 *   LHCI_BASE_URL=http://localhost:3000 tools/lighthouse/node_modules/.bin/lhci collect --config=apps/web/lighthouserc.cjs
 *
 * Budgets are deliberately generous. The point for now is that the gate exists
 * and catches a regression; the values ratchet at phase exit (SHO-68). The
 * baseline they were set against is recorded in docs/surface-web.md.
 */

const base = (process.env.LHCI_BASE_URL || "http://localhost:3000").replace(/\/$/, "");

// Vercel previews sit behind Deployment Protection. The bypass secret goes on
// the query string, not in `extraHeaders`: Lighthouse sends extra headers with
// every request, including to Shopify's CDN and Klaviyo, which would hand the
// secret to third parties. `x-vercel-set-bypass-cookie` makes Vercel set a
// cookie on the document response, so the page's own chunks load too. The
// workflow redacts the secret from the saved reports before uploading them.
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const withBypass = (path) =>
  bypass
    ? `${base}${path}?x-vercel-protection-bypass=${encodeURIComponent(bypass)}&x-vercel-set-bypass-cookie=true`
    : `${base}${path}`;

// The home page, a listing and a product page: the three templates most
// shoppers see, and the same three Shopify's action audits on the theme (its
// entrypoint lists `/`, a product and a collection). The home page was left
// out while `/` redirected to a collection; it has been a real page since
// SHO-61. Search results join once predictive search (SHO-103) is in.
const PATHS = ["/", "/collections/best-sellers", "/products/magnesium-glycinate"];

/**
 * Median of three runs, per metric, so one noisy run can neither pass nor fail
 * a PR.
 *
 * ⚠️ `median`, not `median-run`. `median-run` picks one representative run (by
 * its other metrics) and checks every budget against that whole run, so a run
 * with a one-off blocking-time spike can still be the one checked: #94 failed
 * on 1,659 ms TBT while its other two runs measured 62 and 34 ms. `median`
 * takes the middle value of each metric across the runs, which is what this
 * comment always meant. A real regression raises all three runs, so it still
 * fails.
 */
const median = { aggregationMethod: "median" };

/**
 * `next start` on this machine (pull requests, local runs), not a deployment.
 *
 * The budgets are the same numbers in both modes. What changes is whether going
 * over one fails or only warns, and only for numbers the host decides:
 *
 * - Largest Contentful Paint warns. It is a simulated slow phone, worked out
 *   from how the page really loaded, and `next start` loads it differently:
 *   HTTP/1.1 without TLS instead of HTTP/2 or 3 with it, gzip instead of
 *   Brotli, no CDN, and Shopify called from the runner. Some of these make the
 *   number better and some worse, and it sits within half a second of the budget
 *   (docs/surface-web.md), so a pass or a fail could be the host's doing.
 * - The performance score warns, because LCP, First Contentful Paint and Speed
 *   Index are 45% of it and have the same problem.
 *
 * Accessibility, layout shift and blocking time stay errors: the HTML, CSS and
 * JavaScript are the ones that ship, on the same kind of runner that audits
 * deployments. Two small differences for blocking time: Vercel's two analytics
 * scripts don't load here (reads lower), and the server shares the machine with
 * Chrome (could read higher; the median of three absorbs a spike). Nothing
 * about HTTPS, canonicals or indexing is asserted in either mode.
 */
const isLocalBuild = ["localhost", "127.0.0.1"].includes(new URL(base).hostname);
const hostDependent = isLocalBuild ? "warn" : "error";

module.exports = {
  ci: {
    collect: {
      url: PATHS.map(withBypass),
      numberOfRuns: 3,
      // Lighthouse's default mobile profile: a mid-range phone on a throttled
      // connection. Core Web Vitals are judged on mobile, so that is the gate.
    },
    assert: {
      assertions: {
        // Ratcheted to just under recent CI actuals (SHO-68, 2026-10-07): single
        // runs ranged perf 0.82-0.99, LCP up to 3.6 s, TBT up to 650 ms, CLS
        // 0.003, and these are medians of three. The old floors (0.5, 6 s,
        // 1.2 s) passed a deliberate 2 s regression (SHO-29).
        //
        // ⚠️ Simulated Lighthouse can't see server time behind a streamed
        // response: a 2 s server wait still scored 0.93. e2e/performance.spec.ts
        // times what actually arrives, and is the gate for that.
        "categories:performance": [hostDependent, { minScore: 0.8, ...median }],
        "categories:accessibility": ["error", { minScore: 0.95, ...median }],
        // Core Web Vitals. Lab data has no INP, so Total Blocking Time stands in
        // for it; field INP comes from Vercel Speed Insights.
        "largest-contentful-paint": [hostDependent, { maxNumericValue: 4000, ...median }],
        "cumulative-layout-shift": ["error", { maxNumericValue: 0.05, ...median }],
        "total-blocking-time": ["error", { maxNumericValue: 600, ...median }],
      },
    },
    upload: {
      // Reports stay on the runner and are uploaded as a workflow artifact.
      // Not `temporary-public-storage`: a preview report would publish the
      // preview URL to a public bucket.
      target: "filesystem",
      outputDir: ".lighthouseci/reports",
      reportFilenamePattern: "%%PATHNAME%%-%%DATETIME%%-report.%%EXTENSION%%",
    },
  },
};
