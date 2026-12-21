/**
 * Generates the CSS forms of the design tokens from `src/tokens.ts`.
 *
 * Two outputs, because the three surfaces consume tokens differently:
 *
 *   theme.css   `@theme { … }` + palette rules — Tailwind v4 (apps/web and
 *               apps/mobile). Tailwind is CSS-first, so the theme is declared
 *               as custom properties rather than in a JS config object.
 *
 *   tokens.css  `:root { … }` + palette rules — plain custom properties for
 *               the Liquid theme (apps/theme), which has no Tailwind and no
 *               build step. Copied into the theme's assets by its own sync
 *               script and committed there.
 *
 * The token values are identical in both; only the wrapper differs. That is
 * the whole point — one source of truth behind three runtimes.
 *
 * Run with Node's built-in type stripping: `node scripts/build-css.ts`
 * (Node >= 22.18 strips TypeScript types without a flag).
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  campaignThemes,
  colours,
  darkColours,
  fontSize,
  radius,
  spacing,
} from "../src/tokens.ts";

const isColourScale = (value: unknown): value is Record<string, string> =>
  typeof value === "object" && value !== null;

/** `brand` + `{500: "#fff"}` -> `--color-brand-500: #fff;` */
const colourLines = (scheme: typeof colours | typeof darkColours): string[] =>
  Object.entries(scheme).flatMap(([name, value]) => {
    if (typeof value === "string") return [`  --color-${name}: ${value};`];
    if (!isColourScale(value)) return [];
    return Object.entries(value).map(
      ([step, hex]) => `  --color-${name}-${step}: ${hex};`,
    );
  });

const namespaceLines = (prefix: string, values: Record<string, string>): string[] =>
  Object.entries(values).map(([key, value]) => `  --${prefix}-${key}: ${value};`);

const paletteRules = `:root {
  color-scheme: light;
${colourLines(colours).join("\n")}
}

/*
 * Plain \`:root\` inside the media query (rather than \`:root:not([data-theme="light"])\`)
 * is required so NativeWind v5's \`react-native-css\` compiler emits dark-mode root
 * variables on native iOS/Android; attribute selectors on \`:root\` are dropped by the
 * native compiler. On web and Shopify Liquid, the \`[data-theme="light"]\` and
 * \`[data-theme="dark"]\` rules below have higher specificity (0,2,0) and override
 * the system media query cleanly.
 */
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
${colourLines(darkColours)
  .map((line) => `  ${line}`)
  .join("\n")}
  }
}

:root[data-theme="light"] {
  color-scheme: light;
${colourLines(colours).join("\n")}
}

:root[data-theme="dark"] {
  color-scheme: dark;
${colourLines(darkColours).join("\n")}
}`;

const campaignThemeRules = Object.entries(campaignThemes)
  .map(
    ([id, theme]) => `[data-campaign-theme="${id}"] {
  --campaign-surface: ${theme.surface};
  --campaign-panel: ${theme.panel};
  --campaign-foreground: ${theme.foreground};
  --campaign-muted: ${theme.muted};
  --campaign-accent: ${theme.accent};
  --campaign-ribbon-surface: ${theme.ribbonSurface};
  --campaign-ribbon-foreground: ${theme.ribbonForeground};
}`,
  )
  .join("\n\n");

/** The token declarations, shared verbatim by both outputs. */
const declarations: string[] = [
  "  /* Colours */",
  ...colourLines(colours),
  "",
  "  /* Spacing */",
  ...namespaceLines("spacing", spacing),
  "",
  "  /* Radii */",
  ...namespaceLines("radius", radius),
  "",
  "  /* Type scale */",
  ...namespaceLines("text", fontSize),
];

const banner = (consumer: string) => `/*
 * GENERATED FILE — DO NOT EDIT.
 * Source: packages/tokens/src/tokens.ts
 * Consumer: ${consumer}
 * Regenerate: pnpm --filter @formulate/tokens build
 */`;

const here = dirname(fileURLToPath(import.meta.url));

const outputs: { file: string; contents: string }[] = [
  {
    file: "theme.css",
    contents: `${banner("apps/web and apps/mobile, via Tailwind v4")}

@theme {
${declarations.join("\n")}
}

${paletteRules}

${campaignThemeRules}
`,
  },
  {
    file: "tokens.css",
    contents: `${banner("apps/theme (Liquid), via assets/tokens.css")}

:root {
${declarations.join("\n")}
}

${paletteRules}

${campaignThemeRules}
`,
  },
];

for (const { file, contents } of outputs) {
  const path = join(here, "..", file);
  writeFileSync(path, contents, "utf8");
  console.log(`Wrote ${path}`);
}
