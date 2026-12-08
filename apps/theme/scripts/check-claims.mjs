/**
 * Fails when shopper-facing copy uses wording the claims guide bans
 * (docs/claims-wording.md, "Review checklist"; SHO-225).
 *
 * Food supplements may not claim to prevent, treat or cure anything, and
 * health claims must be authorised ones, word for word. A word list can't
 * check the second; it can stop the words that are never acceptable:
 * "probiotic", "detox", "boost", "cure", "heal", "prevent", "treat", "anti-…".
 * It checks values, not keys or comments, and reports file, key and word.
 *
 * Ingredient lists keep their legal function names, so "antioxidant (…)",
 * as in "antioxidant (mixed tocopherols)", is allowed.
 *
 * Covers the theme's copy (locales/). Product copy lives in Shopify, and the
 * draft catalogue (docs/catalogue/double-helix/shopify-draft.csv) is checked
 * by hand until its wording is settled.
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

export const BANNED =
  /\b(probiotics?|detox\w*|boost(s|ed|ing|er)?|cur(e|es|ed|ing)|heal(s|ed|ing)?|prevent(s|ed|ing|ion)?|treat(s|ed|ing|ment)?|anti-?(?!oxidant \()[a-z]+)\b/i;

/**
 * Every string in a JSON value, with its dotted key.
 * @param {unknown} value
 * @param {string} key
 * @returns {Generator<[string, string]>}
 */
// Its CRAP score is an estimate that assumes no test runs it. It's a lint
// script's small recursive walk, checked by running the lint itself.
// fallow-ignore-next-line complexity
function* strings(value, key = "") {
  if (typeof value === "string") yield [key, value];
  else if (value && typeof value === "object") {
    for (const [name, child] of Object.entries(value)) {
      yield* strings(child, key ? `${key}.${name}` : name);
    }
  }
}

/** @returns {Promise<string[]>} One line per finding. */
export const findClaims = async () => {
  const findings = [];
  const dir = `${root}locales/`;
  for (const file of (await readdir(dir)).filter((name) => name.endsWith(".json"))) {
    const json = JSON.parse(await readFile(`${dir}${file}`, "utf8"));
    for (const [key, text] of strings(json)) {
      const match = text.match(BANNED);
      if (match) findings.push(`locales/${file}: ${key}: "${match[0]}" in "${text}"`);
    }
  }
  return findings;
};

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  const findings = await findClaims();
  if (findings.length > 0) {
    console.error("Wording the claims guide bans (docs/claims-wording.md):");
    for (const finding of findings) console.error(`  ${finding}`);
    process.exit(1);
  }
  console.log("Claims wording: no banned words in locales/.");
}
