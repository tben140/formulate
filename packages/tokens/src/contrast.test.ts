import { describe, expect, it } from "vitest";

import { colours } from "./tokens";

/**
 * WCAG 2.2 contrast for the colour pairs the surfaces use for text (SHO-225).
 * The tokens feed web, the app and the theme, so a change here that drops a
 * pair below AA fails before it reaches any of them.
 */

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
};

const { brand } = colours;

/** [text, background, what uses it]. AA for body text is 4.5:1. */
const TEXT_PAIRS: [string, string, string][] = [
  [colours.foreground, colours.surface, "body text"],
  [colours.foreground, colours["surface-muted"], "text on muted panels"],
  [colours["foreground-muted"], colours.surface, "secondary text"],
  [colours.danger, colours.surface, "errors"],
  [colours.success, colours.surface, "confirmations"],
  [colours.success, colours["surface-muted"], "confirmations on muted panels"],
  [brand[600], colours.surface, "links"],
  [colours.surface, brand[600], "button labels"],
  [colours.surface, brand[700], "button labels on hover"],
  [colours.foreground, brand[50], "selected options"],
];

/**
 * Below AA for body text, so not for text. Measured 3 Dec 2026; axe scans
 * on all three surfaces find them in no text today. Listed so a design change
 * that fixes one shows up here, and so nobody reaches for them.
 */
const NOT_FOR_TEXT: [string, string, number][] = [
  [colours["foreground-muted"], colours["surface-muted"], 4.34],
  [colours["foreground-muted"], brand[50], 4.35],
  [colours.danger, colours["surface-muted"], 4.41],
];

describe("token contrast", () => {
  it.each(TEXT_PAIRS)("%s on %s (%s) meets WCAG AA", (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NOT_FOR_TEXT)("%s on %s is still %d:1, below AA", (text, background, ratio) => {
    expect(contrast(text, background)).toBeCloseTo(ratio, 2);
  });
});
