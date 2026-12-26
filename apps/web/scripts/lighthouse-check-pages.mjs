/**
 * Fails when a measured page had no product photos.
 *
 * Usage: node apps/web/scripts/lighthouse-check-pages.mjs .lighthouseci/reports
 *
 * When Shopify fails, a page still answers 200 with a short error message,
 * which scores well. The pages ask Shopify on every request, so a page that was
 * right before the audit can still fail during it. Each report lists what its
 * own run loaded, so this checks the runs that were scored.
 */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

const dir = process.argv[2] ?? ".lighthouseci/reports";
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

const isPhoto = ({ url, statusCode }) =>
  statusCode === 200 && decodeURIComponent(url).includes("cdn.shopify.com/s/files/");

const empty = manifest.filter((entry) => {
  const lhr = JSON.parse(readFileSync(join(dir, basename(entry.jsonPath)), "utf8"));
  return !lhr.audits["network-requests"]?.details?.items?.some(isPhoto);
});

for (const entry of empty) {
  // The path only: the query string can carry the preview bypass secret.
  const path = new URL(entry.url).pathname;
  console.log(
    `::error::${path} loaded no product photo in one of its runs, so Shopify's data was missing and its scores don't count`,
  );
}
if (manifest.length === 0) console.log("::error::There are no Lighthouse reports");
process.exitCode = empty.length > 0 || manifest.length === 0 ? 1 : 0;
