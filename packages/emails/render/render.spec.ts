import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Request } from "@playwright/test";

// Paths, not URLs: a template's name may hold a space, # or %.
const templates = fileURLToPath(new URL("../templates/", import.meta.url));
const out = fileURLToPath(new URL("../screenshots/", import.meta.url));
const names = readdirSync(templates).filter((file) => file.endsWith(".html"));

/** What Klaviyo puts in place of its tags, so the page renders as sent. */
const SAMPLE: Readonly<Record<string, string>> = {
  "{% unsubscribe_link %}": "https://www.doublehelixsupplements.co.uk/unsubscribe",
  "{% manage_preferences_link %}": "https://www.doublehelixsupplements.co.uk/preferences",
  "{{ organization.name }}": "Double Helix",
  "{{ organization.full_address }}": "Demo address, United Kingdom",
};
const asSent = (html: string) =>
  Object.entries(SAMPLE).reduce(
    (page, [tag, value]) => page.replaceAll(tag, value),
    html,
  );

/**
 * Gmail on a non-Google account, among others, drops <style>: only inline
 * styles are left. Comments are matched first and kept, so one that mentions
 * <style> isn't cut open, which would comment out the message after it.
 */
const withoutStyles = (html: string) =>
  html.replace(/(<!--[\s\S]*?-->)|<style[\s\S]*?<\/style\s*>/gi, "$1");

/**
 * One stylesheet or inline style without its dark-mode declaration. Whole
 * declarations only: `prefers-color-scheme:` also ends in `color-scheme:`.
 */
const withoutDeclaration = (style: string) =>
  style.replace(/(?<![\w-])(supported-color-schemes|color-scheme)\s*:[^;}"'<]*;?/gi, "");

/**
 * What the Gmail and Outlook apps see: they ignore an email's dark-mode
 * declaration and styles and invert it themselves. Chromium only inverts a
 * page that hasn't declared dark support, so the declaration goes.
 */
const undeclared = (html: string) =>
  html
    // Each stylesheet and inline style on its own, so a declaration with no final
    // semicolon ends where its style does, not further down the page.
    .replace(
      /(<!--[\s\S]*?-->)|<style[\s\S]*?<\/style\s*>|\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi,
      (match, comment: string | undefined) => comment ?? withoutDeclaration(match),
    )
    // However it's written: any attribute order, any quotes or none.
    .replace(/<meta\b[^>]*\bname\s*=\s*["']?(supported-)?color-schemes?\b[^>]*>/gi, "")
    .replace(/prefers-color-scheme\s*:\s*dark/gi, "prefers-color-scheme: never");

/**
 * The colour of a 1×1 PNG screenshot. The first pixel of a PNG row reads the
 * same under every filter type, so it's the raw bytes after the filter byte.
 */
const pixel = (png: Buffer): [number, number, number] => {
  const data: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString("ascii", at + 4, at + 8) === "IDAT")
      data.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  return [raw[1]!, raw[2]!, raw[3]!];
};

/**
 * The only thing a template may fetch while it renders is an image from
 * Shopify's CDN: a template shouldn't choose what else a runner contacts.
 */
const mayFetch = (request: Request) =>
  request.resourceType() === "image" &&
  request.url().startsWith("https://cdn.shopify.com/");

const escaped = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

test("removing the dark-mode declaration leaves the rest of the email alone", () => {
  const rest = '<div style="display: none; opacity: 0">Preview</div>';
  expect(undeclared(`<body style="margin: 0; color-scheme: light dark">${rest}`)).toBe(
    `<body style="margin: 0; ">${rest}`,
  );
  expect(undeclared(`<style>:root { color-scheme: light dark }</style>${rest}`)).toBe(
    `<style>:root { }</style>${rest}`,
  );
});

/** A phone, and a desktop client's reading pane. */
const WIDTHS = [375, 800] as const;

for (const name of names) {
  const html = asSent(readFileSync(join(templates, name), "utf8"));
  const base = name.replace(/\.html$/, "");

  for (const width of WIDTHS) {
    test(`${base} at ${width}px`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      const refused: string[] = [];
      await page.route("**/*", (route) => {
        if (mayFetch(route.request())) return route.continue();
        refused.push(route.request().url());
        return route.abort();
      });
      const variants = [
        ["", info.project.name === "forced-dark" ? undeclared(html) : html],
      ] as [string, string][];
      if (info.project.name === "light")
        variants.push(["-no-style", withoutStyles(html)]);

      for (const [suffix, content] of variants) {
        await page.setContent(content, { waitUntil: "load" });
        // Saved before the checks below, so a failure leaves its picture behind.
        mkdirSync(join(out, base), { recursive: true });
        await page.screenshot({
          path: join(out, base, `${info.project.name}${suffix}-${width}.png`),
          fullPage: true,
        });

        // Nothing may push the page sideways on a phone.
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `horizontal scroll${suffix}`).toBeLessThanOrEqual(0);

        // The browser really did repaint it. Chromium's headless shell ignores
        // the WebContentsForceDark feature flag, and this mode silently matched
        // light until it was checked.
        if (info.project.name === "forced-dark") {
          const corner = pixel(
            await page.screenshot({ clip: { x: 2, y: 2, width: 1, height: 1 } }),
          );
          expect(Math.max(...corner), "forced dark left the page light").toBeLessThan(96);
        }
      }

      // Contrast and the rest of WCAG AA, in the palette this mode shows.
      // Forced dark is the browser's repaint, which axe can't see, so it's
      // checked by eye from the screenshots.
      if (info.project.name !== "forced-dark") {
        await page.setContent(html, { waitUntil: "load" });
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(
          violations.map(
            (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
          ),
        ).toEqual([]);
      }
      expect(refused, "only cdn.shopify.com images may load").toEqual([]);
    });
  }
}

test.afterAll(() => {
  // A contact sheet of every screenshot, to compare modes side by side.
  const modes = ["light", "light-no-style", "dark", "forced-dark"];
  const rows = names
    .map((name) => name.replace(/\.html$/, ""))
    .flatMap((base) =>
      WIDTHS.map(
        (width) =>
          `<h2>${escaped(base)} · ${width}px</h2><div class="row">${modes
            .map(
              (mode) =>
                `<figure><img src="${encodeURIComponent(base)}/${mode}-${width}.png" alt="${escaped(base)} ${mode} ${width}px"><figcaption>${mode}</figcaption></figure>`,
            )
            .join("")}</div>`,
      ),
    )
    .join("\n");
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Email renders</title><style>body{font:14px system-ui;margin:24px}.row{display:flex;gap:16px;align-items:flex-start;overflow-x:auto}figure{margin:0}img{border:1px solid #ccc;max-width:420px}</style>${rows}`,
  );
});
