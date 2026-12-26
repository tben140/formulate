import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkEmail, checkStructure, checkSupport, GMAIL_CLIP_BYTES } from "./check";

const templates = fileURLToPath(new URL("../templates/", import.meta.url));
const read = (name: string) => readFileSync(join(templates, name), "utf8");
const starter = read("starter.html");

describe("the templates", () => {
  for (const name of readdirSync(templates).filter((file) => file.endsWith(".html"))) {
    it(`${name} passes every check`, () => {
      expect(checkEmail(read(name)).errors).toEqual([]);
    });
  }
});

describe("checkStructure", () => {
  const errorsFor = (html: string) => checkStructure(html).errors.join("\n");

  it("wants dark mode declared and styled", () => {
    const html = starter
      .replace(/<meta name="color-scheme"[^>]*>/, "")
      .replace(/<meta name="supported-color-schemes"[^>]*>/, "")
      .replace("@media (prefers-color-scheme: dark)", "@media (min-width: 1px)");
    const errors = errorsFor(html);
    expect(errors).toMatch('name="color-scheme"');
    expect(errors).toMatch('name="supported-color-schemes"');
    expect(errors).toMatch("prefers-color-scheme: dark");
  });

  it("⚠️ counts only dark-mode styles a dark screen would use", () => {
    const styles = (css: string) =>
      errorsFor(
        starter
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
          .replace("</head>", `<style>${css}</style></head>`),
      );
    const missing = "prefers-color-scheme: dark";
    for (const query of [
      "(prefers-color-scheme: dark)",
      "screen and (prefers-color-scheme:dark)",
    ])
      expect(styles(`@media ${query} { .a { color: #fff } }`)).not.toMatch(missing);
    for (const css of [
      '.a::after { content: "@media (prefers-color-scheme: dark) { .a { color: red } }" }',
      "@media not all and (prefers-color-scheme: dark) { .a { color: #fff } }",
      "@media print and (prefers-color-scheme: dark) { .a { color: #fff } }",
      "@media (prefers-color-scheme: dark) { }",
      "@media (prefers-color-scheme: dark) { .a { } }",
    ])
      expect(styles(css)).toMatch(missing);
  });

  it("wants lang, presentation tables and described images", () => {
    const html = starter
      .replace(/(<html[^>]*?)\s+lang="en"/, "$1")
      .replace(/role="presentation"(\s+class="container")/, "$1")
      .replace("</h1>", '</h1><img src="https://cdn.shopify.com/a.png">');
    const errors = errorsFor(html);
    expect(errors).toMatch("lang attribute");
    expect(errors).toMatch('role="presentation"');
    expect(errors).toMatch("no alt attribute");
    expect(errors).toMatch("width attribute");
  });

  it("counts only Klaviyo's tag as an unsubscribe link", () => {
    const site = "https://www.doublehelixsupplements.co.uk/";
    for (const target of [
      `${site}?utm_campaign=unsubscribe`,
      `${site}unsubscribe`,
      "{% manage_preferences_link %}?from=unsubscribe",
    ])
      expect(errorsFor(starter.replace("{% unsubscribe_link %}", target))).toMatch(
        "No unsubscribe link",
      );
    expect(
      errorsFor(starter.replace("{% unsubscribe_link %}", "{%unsubscribe_link%}")),
    ).toBe("");
  });

  it("checks links and the unsubscribe link", () => {
    const html = starter
      .replace("{% unsubscribe_link %}", "https://www.doublehelixsupplements.co.uk/")
      .replace(
        "https://www.doublehelixsupplements.co.uk/collections/best-sellers",
        "http://localhost:3000/",
      )
      .replace('href="mailto:', 'href="#" data-was="mailto:');
    const errors = errorsFor(html);
    expect(errors).toMatch("No unsubscribe link");
    expect(errors).toMatch("http://localhost:3000/ must be https:");
    expect(errors).toMatch("goes nowhere");
  });

  it("allows Klaviyo's template tags as link targets", () => {
    expect(errorsFor(starter)).not.toMatch("manage_preferences_link");
  });

  it("still wants text on a link whose target is a template tag", () => {
    const html = starter.replace(/>\s*Email preferences\s*</, "><");
    expect(errorsFor(html)).toMatch(
      "The link to {% manage_preferences_link %} has no text",
    );
  });

  it("doesn't count what's commented out", () => {
    const dark = "@media (prefers-color-scheme: dark)";
    const html = starter
      .replace(dark, `/* ${dark} {} */ @media (min-width: 1px)`)
      .replace(/>\s*Email preferences\s*</, "><!-- Email preferences --><");
    const errors = errorsFor(html);
    expect(errors).toMatch("prefers-color-scheme: dark");
    expect(errors).toMatch("{% manage_preferences_link %} has no text");
  });

  it("wants a complete link to the public site", () => {
    const linking = (href: string) =>
      errorsFor(starter.replace("</h1>", `</h1><a href="${href}">Go</a>`));
    for (const href of ["https:", "mailto:", "tel:"])
      expect(linking(href)).toBe(`${href} isn't a complete address.`);
    for (const href of [
      "https://example.com/",
      "https://web.vercel.app/",
      "https://www.doublehelixsupplements.co.uk.example.com/",
    ])
      expect(linking(href)).toBe(`${href} isn't the public site.`);
    for (const href of [
      "https://www.doublehelixsupplements.co.uk/a?b=1",
      "mailto:hello@doublehelixsupplements.co.uk",
      "tel:+441610000000",
      "{{ event.URL }}",
      "{% if a %}{{ a }}{% endif %}",
    ])
      expect(linking(href)).toBe("");
    // A tag that's never closed isn't filled in, so it's just a broken address.
    for (const href of [
      "{{ event.URL }",
      "{% manage_preferences_link",
      "{{ a }}{{ b }",
      "{{ a }{{ b }}",
    ])
      expect(linking(href)).toBe(`${href} must be https:, mailto: or tel:.`);
  });

  it("refuses scripts and forms, and anything Gmail would clip", () => {
    const html = starter.replace(
      "</body>",
      `<script>1</script><form></form><!-- ${"x".repeat(GMAIL_CLIP_BYTES)} --></body>`,
    );
    const errors = errorsFor(html);
    expect(errors).toMatch("<script>");
    expect(errors).toMatch("<form>");
    expect(errors).toMatch("Gmail clips");
  });
});

describe("checkSupport", () => {
  it("passes features that degrade safely", () => {
    expect(checkSupport(starter).errors).toEqual([]);
  });

  it("fails a feature nobody has reviewed", () => {
    const html = starter.replace(
      "</h1>",
      '</h1><div style="display:grid; grid-template-columns:1fr 1fr"></div>',
    );
    expect(checkSupport(html).errors.join("\n")).toMatch(/grid/i);
  });

  it("isn't fooled by capital letters", () => {
    for (const html of [
      starter.replace("</h1>", '</h1><div style="display:GRID"></div>'),
      starter.replace("</h1>", "</h1><div style='DISPLAY:grid'></div>"),
      starter.replace("</head>", "<style>.a { Display: Grid }</style></head>"),
    ])
      expect(checkSupport(html).errors.join("\n")).toMatch("display:grid");
  });

  it("isn't fooled by !important", () => {
    const inline = '</h1><div style="display: grid !important"></div>';
    const sheet = "<style>.a { display: grid ! important }</style></head>";
    for (const html of [
      starter.replace("</h1>", inline),
      starter.replace("</head>", sheet),
    ])
      expect(checkSupport(html).errors.join("\n")).toMatch(/display:\s*grid/i);
  });

  it("isn't misled by @media written inside a string", () => {
    const css =
      '.a::after { content: "@media {" } @media screen { .b { display: grid } }';
    expect(
      checkSupport(
        starter.replace("</head>", `<style>${css}</style></head>`),
      ).errors.join("\n"),
    ).toMatch("grid");
  });

  it("looks inside @media, nested or not, and past the end of it", () => {
    const grid = ".a { display: grid }";
    for (const css of [
      `@media (max-width: 1px) { .b { color: red } ${grid} }`,
      `@media screen { @media (max-width: 1px) { ${grid} } }`,
      `@media screen { .b { color: red } } ${grid}`,
      // A brace in a string closes nothing.
      `@media screen { .b { font-family: "}" } ${grid} }`,
      `@media screen { .b { font-family: '\\'}' } ${grid} }`,
      // Nor does one start a comment.
      `@media screen { .b { font-family: "/*" } ${grid} .c { font-family: "*/" } }`,
    ]) {
      const html = starter.replace("</head>", `<style>${css}</style></head>`);
      expect(checkSupport(html).errors.join("\n")).toMatch(/grid/i);
    }
    // The apostrophe in a comment doesn't start a string.
    const off = `<style>/* don't: @media screen { ${grid} } */</style></head>`;
    expect(checkSupport(starter.replace("</head>", off)).errors).toEqual([]);
  });
});
