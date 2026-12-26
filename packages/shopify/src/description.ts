/**
 * A product's rich-text description as plain blocks, for web and the app.
 *
 * Shopify's plain `description` strips the HTML without adding breaks, so a
 * heading runs into the paragraph around it ("…a day.Choose your flavourThree
 * flavours…"). `descriptionHtml` keeps the structure, but the app can't render
 * HTML and web shouldn't inject merchant markup. So both render these blocks.
 *
 * Read with htmlparser2, so nesting (a list inside a `<div>`), `>` inside an
 * attribute and every named character (`&eacute;`) come out right. Headings,
 * paragraphs and lists keep their shape; inline formatting keeps its text and
 * loses its tags; `<br>` is a line break. A bulleted list nested in a bulleted
 * one flattens into it. With numbers involved, the nested list stands on its own
 * and the outer one carries on after it, so no step's number changes. Scripts, styles and other non-text elements are dropped.
 */

import { Parser } from "htmlparser2";

export type DescriptionBlock =
  | {
      readonly kind: "heading";
      /** 1 to 6, as in the source: what makes a heading a subheading. */
      readonly level: number;
      readonly text: string;
    }
  | { readonly kind: "paragraph"; readonly text: string }
  | {
      readonly kind: "list";
      readonly ordered: boolean;
      /** The first item's number, when it isn't 1: steps split by a heading. */
      readonly start?: number;
      readonly items: readonly string[];
    };

/** Tags that end the text before them and start a new block. */
const BLOCK_TAGS = new Set([
  "p",
  "div",
  "blockquote",
  "section",
  "article",
  "header",
  "footer",
  "aside",
  "figure",
  "figcaption",
  "pre",
  "table",
  "tr",
  "td",
  "th",
  "dl",
  "dt",
  "dd",
  "hr",
]);
const HEADING = /^h[1-6]$/;
/** Their text is never shown. */
const SKIPPED_TAGS = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "svg",
  "iframe",
]);

// `<br>` is held as U+2028 while text is gathered, so collapsing whitespace
// can tell it from newlines in the source, which are only spacing.
const BR = "\u2028";

/** Whitespace collapses to one space; each `<br>` becomes a newline. */
const tidy = (text: string): string =>
  text
    .replace(/[ \t\r\n\f\v\u00a0]+/g, " ")
    .replaceAll(BR, "\n")
    .replace(/ *\n */g, "\n")
    .trim();

type OpenList = {
  readonly ordered: boolean;
  start?: number;
  readonly items: string[];
  /** The number the next `<li>` takes: counted from the source, not `items`. */
  next: number;
  /**
   * The `<li>` being read: none, one with no text yet, one with some, or one
   * whose text a nested list has already interrupted.
   */
  entry: "none" | "new" | "started" | "resumed";
};

const openList = (name: string, start: string | undefined): OpenList => ({
  ordered: name === "ol",
  items: [],
  next: /^-?\d+$/.test(start ?? "") ? Number(start) : 1,
  entry: "none",
});

/** The same list, carrying on after a nested one has been written out. */
const resumedList = (outer: OpenList): OpenList => ({
  ordered: outer.ordered,
  items: [],
  next: outer.next,
  entry: outer.entry === "started" ? "resumed" : outer.entry,
});

const startEntry = (list: OpenList) => {
  list.next += 1;
  list.entry = "new";
};

/**
 * Text inside a list. All of one `<li>`'s text is one entry, a line per
 * paragraph, so a paragraph never takes a step's number. False when it belongs
 * to a numbered step already written out, before a nested list.
 */
const addToList = (list: OpenList, text: string): boolean => {
  if (list.entry === "started") {
    list.items[list.items.length - 1] += `\n${text}`;
    return true;
  }
  if (list.entry === "resumed" && list.ordered) return false;
  if (list.entry === "none") list.next += 1;
  else list.entry = "started";
  const number = list.next - 1;
  if (list.ordered && list.items.length === 0 && number !== 1) list.start = number;
  list.items.push(text);
  return true;
};

export const descriptionBlocks = (
  html: string | null | undefined,
): DescriptionBlock[] => {
  if (!html) return [];
  const blocks: DescriptionBlock[] = [];

  let text = "";
  // Levels of the headings now open, innermost last.
  const headings: number[] = [];
  let skipDepth = 0;
  // The open lists, innermost last. A bulleted list inside a bulleted one is
  // the same entry twice, so its items join it.
  const lists: OpenList[] = [];

  const flush = () => {
    const done = tidy(text);
    text = "";
    if (!done) return;
    const level = headings.at(-1);
    const list = lists.at(-1);
    if (list && addToList(list, done)) return;
    if (!list && level !== undefined) blocks.push({ kind: "heading", level, text: done });
    else blocks.push({ kind: "paragraph", text: done });
  };

  /** Writes out what a list has so far. */
  const endList = (list: OpenList | undefined) => {
    if (!list?.items.length) return;
    const { ordered, start, items } = list;
    blocks.push({
      kind: "list",
      ordered,
      ...(start === undefined ? {} : { start }),
      items,
    });
  };

  const startList = (name: string, start: string | undefined) => {
    const outer = lists.at(-1);
    if (outer && !outer.ordered && name === "ul") {
      lists.push(outer);
      return;
    }
    if (outer) {
      endList(outer);
      // The same list wherever it's open, carrying on after the nested one.
      const rest = resumedList(outer);
      for (const [at, open] of lists.entries()) if (open === outer) lists[at] = rest;
    }
    lists.push(openList(name, start));
  };

  const closeList = () => {
    const list = lists.pop();
    if (list !== lists.at(-1)) endList(list);
  };

  const startsBlock = (name: string) =>
    name === "li" || HEADING.test(name) || BLOCK_TAGS.has(name);

  const parser = new Parser(
    {
      onopentag(name, attributes) {
        if (SKIPPED_TAGS.has(name)) {
          skipDepth += 1;
          return;
        }
        if (skipDepth > 0) return;
        if (name === "br") {
          text += BR;
        } else if (name === "ul" || name === "ol") {
          flush();
          startList(name, attributes.start);
        } else if (startsBlock(name)) {
          flush();
          const list = lists.at(-1);
          if (name === "li" && list) startEntry(list);
          if (HEADING.test(name)) headings.push(Number(name[1]));
        }
      },
      ontext(chunk) {
        if (skipDepth === 0) text += chunk;
      },
      onclosetag(name) {
        if (SKIPPED_TAGS.has(name)) {
          skipDepth = Math.max(0, skipDepth - 1);
          return;
        }
        if (skipDepth > 0) return;
        if (name === "ul" || name === "ol") {
          flush();
          closeList();
        } else if (startsBlock(name)) {
          flush();
          const list = lists.at(-1);
          if (name === "li" && list) list.entry = "none";
          if (HEADING.test(name)) headings.pop();
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true },
  );
  parser.write(html);
  parser.end();
  flush();
  // htmlparser2 closes tags left open at the end, so a list is already ended;
  // this only guards against a parser that doesn't.
  while (lists.length > 0) closeList();
  return blocks;
};

export type DescriptionSection = {
  readonly title: string;
  readonly blocks: readonly DescriptionBlock[];
};

/** The title for description text that has no heading of its own. */
export const DESCRIPTION_DETAILS_TITLE = "Details";

/**
 * A description split for the product page: one opening paragraph to show
 * beside the buy box, and the rest as titled sections that start closed.
 *
 * On a phone the buy box used to sit below the whole description (about
 * 1,700px down on Whey Protein). The summary keeps the product's one-line
 * pitch above it; everything else moves below, a heading per section. Text
 * before the first heading, after the summary, goes in a "Details" section.
 */
export const descriptionSections = (
  blocks: readonly DescriptionBlock[],
): {
  readonly summary: string | null;
  readonly sections: readonly DescriptionSection[];
} => {
  const [first, ...rest] = blocks;
  const summary = first?.kind === "paragraph" ? first.text : null;
  const remaining = summary === null ? blocks : rest;

  const sections: { title: string; blocks: DescriptionBlock[] }[] = [];
  // The headings above the current text, outermost first. `used` once
  // something has appeared under one.
  const path: { level: number; text: string; used: boolean }[] = [];
  const pathTitle = () => path.map((heading) => heading.text).join(" — ");

  const addTo = (title: string, block: DescriptionBlock) => {
    const current = sections.at(-1);
    if (current?.title === title) current.blocks.push(block);
    else sections.push({ title, blocks: [block] });
  };

  // A heading with nothing under it can still be the message ("Keep out of
  // reach of children"). It can't be a section, which would open on nothing,
  // so its words are shown as text.
  const keepBareHeading = () => {
    if (path.length === 0 || path.at(-1)?.used) return;
    addTo(DESCRIPTION_DETAILS_TITLE, { kind: "paragraph", text: pathTitle() });
    // Shown now, so the next heading at a parent's level ends that parent.
    // Otherwise "Storage" would become "Do not use if: — Storage".
    for (const heading of path) heading.used = true;
  };

  for (const block of remaining) {
    if (block.kind !== "heading") {
      addTo(pathTitle() || DESCRIPTION_DETAILS_TITLE, block);
      for (const heading of path) heading.used = true;
      continue;
    }
    // Consecutive headings often name a category and then a specific product
    // or serving, so an unused heading at the same level stays on the label.
    const ends = (heading: { level: number; used: boolean }) =>
      heading.level > block.level || (heading.level === block.level && heading.used);
    const last = path.at(-1);
    if (last && ends(last)) keepBareHeading();
    // Only what this heading ends comes off. A parent stays on every one of
    // its subsections: "Breastfeeding" alone loses "Do not use if:".
    while (path.length > 0 && ends(path.at(-1)!)) path.pop();
    path.push({ level: block.level, text: block.text, used: false });
  }
  keepBareHeading();
  return { summary, sections };
};
