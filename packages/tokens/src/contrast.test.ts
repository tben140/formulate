/**
 * WCAG 2.1 AA contrast and structural parity tests for `@formulate/tokens`.
 *
 * Colour regressions are invisible to typecheck and lint. Verifying every
 * foreground/background pair mathematically prevents low-contrast text or
 * drifted light/dark keys from landing on any of the three surfaces.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { campaignThemes, colours, darkColours } from "./tokens.ts";

const AA_NORMAL = 4.5;
const AAA_NORMAL = 7.0;

const parseHex = (hex: string): readonly [number, number, number] => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(match !== null, `Expected 6-digit hex colour, received "${hex}"`);
  const value = match[1];
  assert.ok(value !== undefined);
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
};

const channelLuminance = (channel: number): number => {
  const srgb = channel / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
};

const relativeLuminance = (hex: string): number => {
  const [r, g, b] = parseHex(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
};

const contrastRatio = (foreground: string, background: string): number => {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
};

const assertContrast = (
  label: string,
  foreground: string,
  background: string,
  minimum: number,
): void => {
  const ratio = contrastRatio(foreground, background);
  assert.ok(
    ratio >= minimum,
    `${label}: ${foreground} on ${background} is ${ratio.toFixed(2)}:1 (minimum ${minimum}:1)`,
  );
};

describe("light and dark token key parity", () => {
  it("defines identical semantic keys in light and dark schemes", () => {
    const lightKeys = Object.keys(colours).sort();
    const darkKeys = Object.keys(darkColours).sort();
    assert.deepEqual(darkKeys, lightKeys);
  });
});

describe("WCAG 2.1 AA contrast across core light and dark schemes", () => {
  const schemes = [
    ["light", colours],
    ["dark", darkColours],
  ] as const;

  for (const [name, scheme] of schemes) {
    it(`meets AA for text, status, selection, gift and action pairs (${name})`, () => {
      assertContrast(
        `${name} foreground on page`,
        scheme.foreground,
        scheme.page,
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground on surface`,
        scheme.foreground,
        scheme.surface,
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground on surface-muted`,
        scheme.foreground,
        scheme["surface-muted"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground-muted on page`,
        scheme["foreground-muted"],
        scheme.page,
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground-muted on surface`,
        scheme["foreground-muted"],
        scheme.surface,
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground-soft on page`,
        scheme["foreground-soft"],
        scheme.page,
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground-soft on surface`,
        scheme["foreground-soft"],
        scheme.surface,
        AA_NORMAL,
      );
      assertContrast(`${name} link on page`, scheme.link, scheme.page, AA_NORMAL);
      assertContrast(`${name} link on surface`, scheme.link, scheme.surface, AA_NORMAL);
      assertContrast(`${name} success on page`, scheme.success, scheme.page, AA_NORMAL);
      assertContrast(
        `${name} success on surface`,
        scheme.success,
        scheme.surface,
        AA_NORMAL,
      );
      assertContrast(
        `${name} success on success-surface`,
        scheme.success,
        scheme["success-surface"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} danger on surface`,
        scheme.danger,
        scheme.surface,
        AA_NORMAL,
      );
      assertContrast(
        `${name} danger on danger-surface`,
        scheme.danger,
        scheme["danger-surface"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} foreground on selection-surface`,
        scheme.foreground,
        scheme["selection-surface"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} gift-foreground on gift-surface`,
        scheme["gift-foreground"],
        scheme["gift-surface"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} on-brand on brand-600`,
        scheme["on-brand"],
        scheme.brand[600],
        AA_NORMAL,
      );
      assertContrast(
        `${name} on-brand on brand-700`,
        scheme["on-brand"],
        scheme.brand[700],
        AA_NORMAL,
      );
      assertContrast(
        `${name} surface on ink-900 (demo notice)`,
        scheme.surface,
        scheme.ink[900],
        AA_NORMAL,
      );
      assertContrast(
        `${name} action-foreground on action-start`,
        scheme["action-foreground"],
        scheme["action-start"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} action-foreground on action-crest`,
        scheme["action-foreground"],
        scheme["action-crest"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} action-foreground on action-mid`,
        scheme["action-foreground"],
        scheme["action-mid"],
        AA_NORMAL,
      );
      assertContrast(
        `${name} action-foreground on action-end`,
        scheme["action-foreground"],
        scheme["action-end"],
        AA_NORMAL,
      );
    });
  }
});

describe("WCAG contrast for precious metals and gemstone badges", () => {
  it("meets AAA for precious metal foil chips across all stops", () => {
    const metals = [
      [
        "gold",
        colours["foil-gold-foreground"],
        colours["foil-gold-start"],
        colours["foil-gold-crest"],
        colours["foil-gold-end"],
      ],
      [
        "silver",
        colours["foil-silver-foreground"],
        colours["foil-silver-start"],
        colours["foil-silver-crest"],
        colours["foil-silver-end"],
      ],
      [
        "bronze",
        colours["foil-bronze-foreground"],
        colours["foil-bronze-start"],
        colours["foil-bronze-crest"],
        colours["foil-bronze-end"],
      ],
    ] as const;

    for (const [metal, ink, start, crest, end] of metals) {
      assertContrast(`foil-${metal} start`, ink, start, AAA_NORMAL);
      assertContrast(`foil-${metal} crest`, ink, crest, AAA_NORMAL);
      assertContrast(`foil-${metal} end`, ink, end, AAA_NORMAL);
    }
  });

  it("meets AA for every gemstone and event badge pair", () => {
    const badges = [
      ["emerald", colours["badge-emerald-foreground"], colours["badge-emerald-surface"]],
      ["ruby", colours["badge-ruby-foreground"], colours["badge-ruby-surface"]],
      [
        "sapphire",
        colours["badge-sapphire-foreground"],
        colours["badge-sapphire-surface"],
      ],
      [
        "amethyst",
        colours["badge-amethyst-foreground"],
        colours["badge-amethyst-surface"],
      ],
      ["amber", colours["badge-amber-foreground"], colours["badge-amber-surface"]],
      [
        "obsidian",
        colours["badge-obsidian-foreground"],
        colours["badge-obsidian-surface"],
      ],
      ["rose", colours["badge-rose-foreground"], colours["badge-rose-surface"]],
      [
        "ultraviolet",
        colours["badge-ultraviolet-foreground"],
        colours["badge-ultraviolet-surface"],
      ],
    ] as const;

    for (const [badge, fg, bg] of badges) {
      assertContrast(`badge-${badge}`, fg, bg, AA_NORMAL);
    }
  });
});

describe("WCAG 2.1 AA contrast for Option B scoped campaign themes", () => {
  for (const [id, theme] of Object.entries(campaignThemes)) {
    it(`meets AA for all text pairs in campaign theme "${id}"`, () => {
      assertContrast(
        `${id} foreground on surface`,
        theme.foreground,
        theme.surface,
        AA_NORMAL,
      );
      assertContrast(
        `${id} foreground on panel`,
        theme.foreground,
        theme.panel,
        AA_NORMAL,
      );
      assertContrast(`${id} muted on surface`, theme.muted, theme.surface, AA_NORMAL);
      assertContrast(`${id} muted on panel`, theme.muted, theme.panel, AA_NORMAL);
      assertContrast(`${id} accent on panel`, theme.accent, theme.panel, AA_NORMAL);
      assertContrast(
        `${id} ribbonForeground on ribbonSurface`,
        theme.ribbonForeground,
        theme.ribbonSurface,
        AA_NORMAL,
      );
    });
  }
});
