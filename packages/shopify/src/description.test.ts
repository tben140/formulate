import { describe, expect, it } from "vitest";

import { descriptionBlocks, descriptionSections } from "./description";

describe("descriptionBlocks", () => {
  it("keeps the structure Shopify's plain description loses", () => {
    // From Whey Protein, 2026-10-04 (shortened).
    const html =
      "<p>One tub holds 30 servings.</p><h3>Choose your flavour</h3><p>Three flavours:</p><ul>\n<li>Vanilla</li>\n<li>Chocolate</li>\n</ul><h3>Storage</h3><p>Keep it dry.</p>";
    expect(descriptionBlocks(html)).toEqual([
      { kind: "paragraph", text: "One tub holds 30 servings." },
      { kind: "heading", level: 3, text: "Choose your flavour" },
      { kind: "paragraph", text: "Three flavours:" },
      { kind: "list", ordered: false, items: ["Vanilla", "Chocolate"] },
      { kind: "heading", level: 3, text: "Storage" },
      { kind: "paragraph", text: "Keep it dry." },
    ]);
  });

  it("turns a character code beyond Unicode into U+FFFD instead of throwing", () => {
    expect(() => descriptionBlocks("<p>A &#x110000; B &#xD800;</p>")).not.toThrow();
    expect(descriptionBlocks("<p>A &#x110000; B</p>")).toEqual([
      { kind: "paragraph", text: "A \uFFFD B" },
    ]);
  });

  it("drops inline tags but keeps their text, and turns <br> into a newline", () => {
    expect(
      descriptionBlocks(
        '<p>Take <strong>one</strong> a <a href="/x">day</a>.<br>With food.</p>',
      ),
    ).toEqual([{ kind: "paragraph", text: "Take one a day.\nWith food." }]);
  });

  it("decodes entities, named and numeric", () => {
    expect(
      descriptionBlocks("<p>Fish &amp; algae &#8212; &pound;20&nbsp;off &#x2019;</p>"),
    ).toEqual([{ kind: "paragraph", text: "Fish & algae — £20 off ’" }]);
  });

  it("keeps the number a list starts at, when it isn't 1", () => {
    for (const [start, kept] of [
      ['start="3"', { start: 3 }],
      ['start="1"', {}],
      ['start="x"', {}],
      ["", {}],
    ] as const)
      expect(descriptionBlocks(`<ol ${start}><li>Mix</li></ol>`)).toEqual([
        { kind: "list", ordered: true, ...kept, items: ["Mix"] },
      ]);
    expect(descriptionBlocks('<ul start="3"><li>Mix</li></ul>')[0]).not.toHaveProperty(
      "start",
    );
  });

  it("numbers ordered lists and skips empty blocks", () => {
    expect(
      descriptionBlocks("<ol><li>Mix</li><li> </li><li>Drink</li></ol><p> </p>"),
    ).toEqual([{ kind: "list", ordered: true, items: ["Mix", "Drink"] }]);
  });

  it("reads plain text and loose text between blocks as paragraphs", () => {
    expect(descriptionBlocks("Just text")).toEqual([
      { kind: "paragraph", text: "Just text" },
    ]);
    expect(descriptionBlocks("Intro<p>Body</p>Outro")).toEqual([
      { kind: "paragraph", text: "Intro" },
      { kind: "paragraph", text: "Body" },
      { kind: "paragraph", text: "Outro" },
    ]);
  });

  it("finds a list wrapped in a <div> (Shopify's editor does this)", () => {
    expect(
      descriptionBlocks("<div><p>Contains:</p><ul><li>Oats</li><li>Milk</li></ul></div>"),
    ).toEqual([
      { kind: "paragraph", text: "Contains:" },
      { kind: "list", ordered: false, items: ["Oats", "Milk"] },
    ]);
  });

  it("isn't fooled by > inside an attribute", () => {
    expect(descriptionBlocks('<p><span title="a > b">Take daily</span></p>')).toEqual([
      { kind: "paragraph", text: "Take daily" },
    ]);
  });

  it("decodes every named character, not just a short list", () => {
    expect(descriptionBlocks("<p>Caf&eacute; &copy; 10&micro;g &frac12;</p>")).toEqual([
      { kind: "paragraph", text: "Café © 10µg ½" },
    ]);
  });

  it("flattens a nested list into its outer list", () => {
    expect(
      descriptionBlocks(
        "<ul><li>Morning<ul><li>with food</li></ul></li><li>Evening</li></ul>",
      ),
    ).toEqual([
      { kind: "list", ordered: false, items: ["Morning", "with food", "Evening"] },
    ]);
  });

  it("keeps the step numbers around a nested list", () => {
    expect(
      descriptionBlocks(
        "<ol><li>Prepare<ul><li>Mix</li><li>Shake</li></ul></li><li>Drink</li></ol>",
      ),
    ).toEqual([
      { kind: "list", ordered: true, items: ["Prepare"] },
      { kind: "list", ordered: false, items: ["Mix", "Shake"] },
      { kind: "list", ordered: true, start: 2, items: ["Drink"] },
    ]);
    // Numbered inside bulleted, two deep, and nothing after it.
    expect(
      descriptionBlocks(
        "<ul><li>Daily<ul><li>Morning<ol><li>Mix</li><li>Drink</li></ol></li></ul></li></ul>",
      ),
    ).toEqual([
      { kind: "list", ordered: false, items: ["Daily", "Morning"] },
      { kind: "list", ordered: true, items: ["Mix", "Drink"] },
    ]);
  });

  it("⚠️ never lets a paragraph or a nested list change a step's number", () => {
    // A paragraph stays inside its step.
    expect(
      descriptionBlocks("<ol><li>Mix<p>With water</p></li><li>Drink</li></ol>"),
    ).toEqual([{ kind: "list", ordered: true, items: ["Mix\nWith water", "Drink"] }]);
    // A step holding only a nested list still counts.
    expect(
      descriptionBlocks("<ol><li><ul><li>Mix</li></ul></li><li>Drink</li></ol>"),
    ).toEqual([
      { kind: "list", ordered: false, items: ["Mix"] },
      { kind: "list", ordered: true, start: 2, items: ["Drink"] },
    ]);
    // Text after the nested list belongs to step 1, already written out.
    expect(
      descriptionBlocks(
        "<ol><li>Prepare<ul><li>Mix</li></ul>Then wait</li><li>Drink</li></ol>",
      ),
    ).toEqual([
      { kind: "list", ordered: true, items: ["Prepare"] },
      { kind: "list", ordered: false, items: ["Mix"] },
      { kind: "paragraph", text: "Then wait" },
      { kind: "list", ordered: true, start: 2, items: ["Drink"] },
    ]);
  });

  it("drops scripts and styles, and keeps headings with inline tags", () => {
    expect(
      descriptionBlocks(
        "<style>p{}</style><h2>How to <em>use</em></h2><script>alert(1)</script><p>Daily.</p>",
      ),
    ).toEqual([
      { kind: "heading", level: 2, text: "How to use" },
      { kind: "paragraph", text: "Daily." },
    ]);
  });

  it("ends a list left open at the end", () => {
    expect(descriptionBlocks("<ol><li>Mix<li>Drink")).toEqual([
      { kind: "list", ordered: true, items: ["Mix", "Drink"] },
    ]);
  });

  it("gives nothing for no description", () => {
    expect(descriptionBlocks(null)).toEqual([]);
    expect(descriptionBlocks("")).toEqual([]);
  });
});

describe("descriptionSections", () => {
  it("keeps the opening paragraph as the summary and groups the rest by heading", () => {
    const blocks = descriptionBlocks(
      "<p>One tub holds 30 servings.</p><h3>Choose your flavour</h3><p>Three flavours:</p><ul><li>Vanilla</li></ul><h3>Storage</h3><p>Keep it dry.</p>",
    );
    expect(descriptionSections(blocks)).toEqual({
      summary: "One tub holds 30 servings.",
      sections: [
        {
          title: "Choose your flavour",
          blocks: [
            { kind: "paragraph", text: "Three flavours:" },
            { kind: "list", ordered: false, items: ["Vanilla"] },
          ],
        },
        { title: "Storage", blocks: [{ kind: "paragraph", text: "Keep it dry." }] },
      ],
    });
  });

  it("puts text before the first heading under Details", () => {
    const blocks = descriptionBlocks(
      "<p>A 30-day capsule.</p><p><em>Draft item.</em></p>",
    );
    expect(descriptionSections(blocks)).toEqual({
      summary: "A 30-day capsule.",
      sections: [
        { title: "Details", blocks: [{ kind: "paragraph", text: "Draft item." }] },
      ],
    });
  });

  it("has no summary when the description opens with a heading or a list", () => {
    expect(
      descriptionSections(descriptionBlocks("<h3>Use</h3><p>Daily.</p>")).summary,
    ).toBeNull();
    expect(
      descriptionSections(descriptionBlocks("<ul><li>One</li></ul>")).sections,
    ).toEqual([
      { title: "Details", blocks: [{ kind: "list", ordered: false, items: ["One"] }] },
    ]);
  });

  it("keeps the parent label on a subsection", () => {
    const blocks = descriptionBlocks("<h2>Nutrition</h2><h3>Per serving</h3><p>5 g</p>");
    expect(descriptionSections(blocks).sections[0]?.title).toBe(
      "Nutrition — Per serving",
    );
  });

  it("keeps the parent label on every subsection, until the next parent", () => {
    const blocks = descriptionBlocks(
      "<h2>Do not use if:</h2><h3>Pregnant</h3><p>Ask for advice.</p><h3>Breastfeeding</h3><p>Ask for advice.</p><h2>Storage</h2><p>Keep it dry.</p>",
    );
    expect(descriptionSections(blocks).sections.map((section) => section.title)).toEqual([
      "Do not use if: — Pregnant",
      "Do not use if: — Breastfeeding",
      "Storage",
    ]);
  });

  it("shows a heading with nothing under it as text, wherever it falls", () => {
    const warning = {
      title: "Details",
      blocks: [{ kind: "paragraph", text: "Keep out of reach of children" }],
    };
    expect(
      descriptionSections(
        descriptionBlocks("<p>Daily.</p><h2>Keep out of reach of children</h2>"),
      ),
    ).toEqual({ summary: "Daily.", sections: [warning] });
    expect(
      descriptionSections(
        descriptionBlocks(
          "<p>Daily.</p><h3>Keep out of reach of children</h3><h2>Storage</h2><p>Keep it dry.</p>",
        ),
      ).sections,
    ).toEqual([
      warning,
      { title: "Storage", blocks: [{ kind: "paragraph", text: "Keep it dry." }] },
    ]);
  });

  it("doesn't carry a parent whose subsection had no text into the next parent", () => {
    const blocks = descriptionBlocks(
      "<h2>Do not use if:</h2><h3>Pregnant</h3><h2>Storage</h2><p>Keep dry.</p>",
    );
    expect(descriptionSections(blocks).sections).toEqual([
      {
        title: "Details",
        blocks: [{ kind: "paragraph", text: "Do not use if: — Pregnant" }],
      },
      { title: "Storage", blocks: [{ kind: "paragraph", text: "Keep dry." }] },
    ]);
  });

  it("handles an empty description", () => {
    expect(descriptionSections([])).toEqual({ summary: null, sections: [] });
  });
});
