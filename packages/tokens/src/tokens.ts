/**
 * The single source of truth for design tokens across web and native.
 *
 * Nothing here imports from a platform. These are plain values, consumed two
 * ways:
 *
 *   1. As TypeScript, imported directly (React Native StyleSheet escape
 *      hatches, chart colours, anything Tailwind can't express).
 *   2. As CSS custom properties in a Tailwind v4 `@theme` block, generated
 *      into `theme.css` by `scripts/build-css.ts`.
 *
 * Because (2) is generated from (1), a colour cannot drift between the two.
 * Never hand-edit theme.css.
 */

/**
 * The brand name, everywhere a person reads it: page titles, headers, footers,
 * the app's name on the home screen.
 *
 * Web and the app import it. The Liquid theme can't import TypeScript, so its
 * Wordmark setting (Theme settings → Brand) keeps its own default, and
 * `scripts/check-brand.ts` fails the build when the two disagree.
 *
 * Not used for Klaviyo's `custom_source` labels ("Double Helix web" and so
 * on). Those identify data, and segments filter on them, so a rename must not
 * change them silently.
 */
export const BRAND_NAME = "Double Helix";

export interface ColourScale {
  readonly 50: string;
  readonly 100: string;
  readonly 200: string;
  readonly 300: string;
  readonly 400: string;
  readonly 500: string;
  readonly 600: string;
  readonly 700: string;
  readonly 800: string;
  readonly 900: string;
}

/** Cool slate blue — reads as technical and product-neutral. */
const brand: ColourScale = {
  50: "#eff5ff",
  100: "#dbe8fe",
  200: "#bfd7fe",
  300: "#93bcfd",
  400: "#609afa",
  500: "#3b7bf6",
  600: "#255deb",
  700: "#1d49d8",
  800: "#1e3daf",
  900: "#1e388a",
};

const ink: ColourScale = {
  50: "#f8fafc",
  100: "#f1f5f9",
  200: "#e2e8f0",
  300: "#cbd5e1",
  400: "#94a3b8",
  500: "#64748b",
  600: "#475569",
  700: "#334155",
  800: "#1e293b",
  900: "#0f172a",
};

export const colours = {
  /** Palette candidates used only by the isolated web theme-transition demo. */
  "demo-porcelain": "#F5F1E9",
  "demo-porcelain-muted": "#EAE5DC",
  "demo-ink": "#20282B",
  "demo-ink-muted": "#2A3336",
  "demo-light-muted": "#5B6261",
  "demo-dark-muted": "#BFC5C3",
  "demo-light-border": "#C8C3BA",
  "demo-dark-border": "#536063",
  "demo-accent": "#B83D28",
  "demo-accent-dark": "#FF927C",
  brand,
  ink,
  /** Semantic aliases. Prefer these in components over raw scale steps. */
  surface: "#ffffff",
  "surface-muted": ink[100],
  foreground: ink[900],
  "foreground-muted": ink[500],
  border: ink[200],
  danger: "#dc2626",
  /**
   * Green-700, not green-600 (#16a34a). Success is used as **text** ("Added to
   * your cart.", "You're on the list."), and #16a34a is 3.30:1 on white,
   * short of WCAG AA's 4.5:1 for body text (SHO-133). This is 5.02:1 on
   * surface and 4.58:1 on surface-muted.
   */
  success: "#15803d",
} as const;

/** Base-4 scale. Keys become Tailwind's `--spacing-*` namespace. */
export const spacing = {
  0: "0px",
  1: "4px",
  2: "8px",
  3: "12px",
  4: "16px",
  5: "20px",
  6: "24px",
  8: "32px",
  10: "40px",
  12: "48px",
  16: "64px",
} as const;

export const radius = {
  none: "0px",
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  full: "9999px",
} as const;

/** Font sizes. Keys become Tailwind's `--text-*` namespace. */
export const fontSize = {
  xs: "12px",
  sm: "14px",
  base: "16px",
  lg: "18px",
  xl: "20px",
  "2xl": "24px",
  "3xl": "30px",
} as const;

/**
 * Typefaces (SHO-110, decided 2026-09-29): DM Sans for everything, DM Mono for
 * numbers a shopper compares (prices, quantities).
 *
 * Each has two forms because the surfaces can't share one:
 *
 *   `stack`   CSS `font-family`, with fallbacks. Web and the Liquid theme.
 *   `family`  A single family name. ⚠️ React Native cannot resolve a CSS stack:
 *             it looks up exactly one name, which must match a font bundled
 *             with the app (expo-font), or it silently uses the system font.
 *
 * The font files live in `packages/tokens/fonts/` and are served by web and the
 * theme under the family name exactly as written here. Web deliberately does
 * not use `next/font`, which renames the family to a hash and would break
 * parity with the theme.
 *
 * Each stack's second entry is a metric-matched fallback (`fallbackFaces`
 * below), so text set in it while the web font loads takes the same space.
 */
export const fontFamily = {
  sans: {
    family: "DM Sans",
    stack:
      '"DM Sans", "DM Sans Fallback", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  mono: {
    family: "DM Mono",
    stack:
      '"DM Mono", "DM Mono Fallback", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
} as const;

/**
 * The font files behind `fontFamily`, one per weight actually used. The
 * surfaces use 400, 500 and 600 only (checked 2026-09-29), so nothing else
 * ships. Latin subset, from Fontsource's build of the Google Fonts release
 * (@fontsource/dm-sans 5.3.0).
 *
 * Bold is 600, not 700: the theme maps `<b>`, `<strong>` and h3–h6 to 600 so
 * no browser fakes a heavier weight. The 400 italic exists for `<em>` in
 * merchant rich text (product descriptions in the theme). Browsers only
 * download a face when text uses it, so the web app pays nothing for it.
 */
export const fontFaces = [
  {
    family: fontFamily.sans.family,
    weight: 400,
    style: "normal",
    file: "dm-sans-latin-400-normal.woff2",
  },
  {
    family: fontFamily.sans.family,
    weight: 400,
    style: "italic",
    file: "dm-sans-latin-400-italic.woff2",
  },
  {
    family: fontFamily.sans.family,
    weight: 500,
    style: "normal",
    file: "dm-sans-latin-500-normal.woff2",
  },
  {
    family: fontFamily.sans.family,
    weight: 600,
    style: "normal",
    file: "dm-sans-latin-600-normal.woff2",
  },
  {
    family: fontFamily.mono.family,
    weight: 400,
    style: "normal",
    file: "dm-mono-latin-400-normal.woff2",
  },
  {
    family: fontFamily.mono.family,
    weight: 500,
    style: "normal",
    file: "dm-mono-latin-500-normal.woff2",
  },
] as const;

export const tokens = { colours, spacing, radius, fontSize, fontFamily } as const;

export type Tokens = typeof tokens;

/**
 * A local font scaled to match each web font's metrics, so the swap to the web
 * font (`font-display: swap`) doesn't move the page. Unscaled, text first laid
 * out in the system font reflowed when DM Sans arrived, and Lighthouse put the
 * theme's collection page at 0.04-0.08 CLS against a 0.05 budget (20 Nov 2026).
 * This is what `next/font` generates, without its renamed family.
 *
 * `local` lists the font and its metric-compatible stand-ins: Linux, including
 * CI's runners, has Liberation or Arimo rather than Arial. The metrics are each
 * font's average character width and vertical metrics in font units, from
 * @capsizecss/metrics 4.4.0; build-css.ts turns them into the overrides.
 */
export const fallbackFaces = [
  {
    family: "DM Sans Fallback",
    local: ["Arial", "Liberation Sans", "Arimo"],
    font: { xWidthAvg: 466, ascent: 992, descent: -310, lineGap: 0, unitsPerEm: 1000 },
    fallback: { xWidthAvg: 913, unitsPerEm: 2048 },
  },
  {
    family: "DM Mono Fallback",
    local: ["Courier New", "Liberation Mono", "Cousine"],
    font: { xWidthAvg: 600, ascent: 992, descent: -310, lineGap: 0, unitsPerEm: 1000 },
    fallback: { xWidthAvg: 1229, unitsPerEm: 2048 },
  },
] as const;
