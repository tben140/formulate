/**
 * Copies the routine quiz's JavaScript into the theme's assets (SHO-215).
 *
 * The theme still has no bundler. This only copies files, the same way
 * sync-tokens.mjs does, so `assets/` keeps working with plain
 * `shopify theme dev` for anyone who never runs this repo's tooling:
 *
 * - **Lit**, as its own published ES modules, unchanged. Its bare imports
 *   (`lit-html`, `@lit/reactive-element`) resolve through the import map in
 *   snippets/scripts.liquid. `reactive-element.js` imports `./css-tag.js`
 *   relatively, which works because `assets/` is flat.
 * - **The quiz's scoring**, packages/shopify/src/routine-quiz.ts with its
 *   types stripped. It has no imports, so stripping types is all it takes,
 *   and the theme recommends exactly what web and the app recommend. One
 *   source of truth, no port to keep in step.
 *
 * CI rebuilds the theme and fails if `assets/` changes, so neither copy can
 * drift from its source.
 *
 * Run: pnpm --filter @formulate/theme build
 */

import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, "..", "assets");

/**
 * A package's root directory. Resolving through its exports map from Node
 * picks the `node` build (which imports an SSR shim), so the browser build is
 * read from the root by name instead.
 *
 * @param {NodeRequire} from
 * @param {string} name
 */
const packageRoot = (from, name) => {
  const entry = from.resolve(name);
  const marker = `/node_modules/${name}/`;
  return entry.slice(0, entry.lastIndexOf(marker) + marker.length);
};

// Lit's own dependencies aren't hoisted to the theme, so each is resolved from
// the package that depends on it.
const fromLit = createRequire(require.resolve("lit"));
const litElement = packageRoot(fromLit, "lit-element");
const fromLitElement = createRequire(join(litElement, "lit-element.js"));
const litHtml = packageRoot(fromLitElement, "lit-html");
const reactiveElement = packageRoot(fromLitElement, "@lit/reactive-element");

for (const file of [
  join(litElement, "lit-element.js"),
  join(litHtml, "lit-html.js"),
  join(reactiveElement, "reactive-element.js"),
  join(reactiveElement, "css-tag.js"),
]) {
  const name = file.slice(file.lastIndexOf("/") + 1);
  copyFileSync(file, join(assets, name));
  console.log(`Wrote ${join(assets, name)}`);
}

const source = join(
  here,
  "..",
  "..",
  "..",
  "packages",
  "shopify",
  "src",
  "routine-quiz.ts",
);
const { outputText } = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    removeComments: false,
  },
});
const header = `// Generated from packages/shopify/src/routine-quiz.ts by
// apps/theme/scripts/sync-vendor.mjs. Do not edit: change the source and run
// \`pnpm --filter @formulate/theme build\`.
// @ts-nocheck
`;
writeFileSync(join(assets, "routine-quiz-core.js"), header + outputText, "utf8");
console.log(`Wrote ${join(assets, "routine-quiz-core.js")}`);
