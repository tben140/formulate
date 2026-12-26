import { caniemail } from "caniemail";
import { parseDocument } from "htmlparser2";

type EmailClientGlobs = Parameters<typeof caniemail>[0]["clients"][number];
type ChildNode = ReturnType<typeof parseDocument>["children"][number];
interface Element {
  readonly name: string;
  readonly attribs: Record<string, string | undefined>;
  readonly children: ChildNode[];
}

const isElement = (node: ChildNode): node is ChildNode & Element => "attribs" in node;

/**
 * The clients Double Helix emails are built for (docs/email-testing.md): the
 * big four inboxes on every platform, and Samsung's, the Android default.
 * caniemail.com's data says what each supports.
 */
export const CLIENTS: readonly EmailClientGlobs[] = [
  "apple-mail.*",
  "gmail.*",
  "outlook.*",
  "yahoo.*",
  "samsung-email.android",
];

/**
 * Features caniemail reports as unsupported somewhere, that the templates use
 * on purpose because each one degrades safely. Anything not listed fails the
 * check: a new feature is either removed or added here with its reason.
 */
export const HANDLED: Readonly<Record<string, string>> = {
  "color-scheme CSS property":
    "Dark-mode opt-in. Clients without it invert colours themselves; the light palette is chosen to survive that.",
  "color-scheme meta tag":
    "As the CSS property: an opt-in that unsupporting clients skip.",
  "@media":
    "Phone and dark-mode refinements. Every layout works at 600px and in light without them.",
  "<style> element":
    "Only refinements live in <style>: every colour and size is also inline, so a client that strips it shows the light design.",
  "<body> element":
    "The page background is repeated on the outer table, which every client keeps.",
  "Class selector":
    "Selectors in <style> only; the inline styles carry the design without them.",
  "Type selector": "Resets only (body, table, img, a).",
  "Attribute selector":
    "Outlook.com's [data-ogsc]/[data-ogsb] dark-mode hooks; harmless elsewhere.",
  "Descendant combinator": "Outlook.com's dark-mode hooks only.",
  "display:none":
    "Hides the preheader. Where it's unsupported, max-height:0 with overflow:hidden still hides it.",
  visibility: "Part of hiding the preheader; display:none and mso-hide cover the rest.",
  opacity: "Part of hiding the preheader.",
  "max-height property": "Part of hiding the preheader.",
  overflow: "Part of hiding the preheader.",
  outline: "The image reset; nothing relies on it.",
  "border-radius": "Rounded corners. Outlook for Windows shows square ones.",
  "height property":
    "height:auto on images, so they scale; width attributes size them in Outlook.",
  "role attribute":
    "role=presentation on layout tables for screen readers; ignored where unsupported.",
};

/** Gmail clips a message longer than this, hiding the rest behind a link. */
export const GMAIL_CLIP_BYTES = 102 * 1024;

export interface CheckResult {
  /** Things to fix before the email can be used. */
  readonly errors: readonly string[];
  /** Worth knowing; not blocking. */
  readonly warnings: readonly string[];
}

const elements = (nodes: readonly ChildNode[]): Element[] =>
  nodes.flatMap((node) =>
    isElement(node)
      ? [node, ...elements(node.children)]
      : "children" in node
        ? elements(node.children)
        : [],
  );

/** What a reader sees or a screen reader says, so not HTML comments. */
const text = (node: ChildNode | Element): string => {
  if ("children" in node) return (node.children as ChildNode[]).map(text).join("");
  return node.type === "text" ? node.data : "";
};

/** The CSS with its comments taken out. A `/*` inside a string isn't one. */
const withoutComments = (css: string) =>
  css.replace(
    /("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|\/\*[\s\S]*?\*\//g,
    (_, string: string | undefined) => string ?? "",
  );

/**
 * The CSS in lower case, as CSS ignores case but caniemail doesn't: it sees
 * `display:grid`, not `DISPLAY:Grid`. Strings, addresses and custom property
 * names keep theirs, since those do depend on it.
 */
const lowerCased = (css: string) =>
  css.replace(
    /("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\([^)]*\)|--[\w-]+)|[A-Z]+/gi,
    (match, keep: string | undefined) => keep ?? match.toLowerCase(),
  );

/** The email with its stylesheets and inline styles in lower case. */
const withLowerCaseStyles = (html: string) =>
  html
    .replace(
      /(<style[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
      (_, open: string, css: string, close: string) => open + lowerCased(css) + close,
    )
    .replace(
      /(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi,
      (_, name: string, double?: string, single?: string, bare?: string) =>
        single === undefined
          ? `${name}"${lowerCased(double ?? bare ?? "")}"`
          : `${name}'${lowerCased(single)}'`,
    );

/** The CSS with its strings blanked, each to the same length. */
const withoutStrings = (css: string) =>
  css.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g, (string) =>
    " ".repeat(string.length),
  );

/**
 * Where the block opened by the brace at `open` ends: its closing brace. One
 * inside a string (`content: "}"`) doesn't count.
 */
const blockEnd = (css: string, open: number): number => {
  const plain = withoutStrings(css);
  let depth = 0;
  for (let at = open; at < plain.length; at++) {
    if (plain[at] === "{") depth++;
    if (plain[at] === "}" && --depth === 0) return at;
  }
  return css.length;
};

/** The CSS with every @media wrapper taken off, leaving the rules it held. */
const withoutMedia = (css: string): string => {
  // Found with the strings blanked: `content: "@media {"` opens nothing.
  const media = /@media[^{]*\{/i.exec(withoutStrings(css));
  if (!media) return css;
  const open = media.index + media[0].length - 1;
  const end = blockEnd(css, open);
  return (
    css.slice(0, media.index) +
    withoutMedia(css.slice(open + 1, end)) +
    withoutMedia(css.slice(end + 1))
  );
};

/**
 * Whether some @media rule really applies on a dark screen: it asks for dark
 * without a `not`, isn't for print or speech, and has a declaration in it.
 */
const stylesDarkMode = (css: string): boolean => {
  const plain = withoutStrings(css);
  return [...plain.matchAll(/@media([^{]*)\{/gi)].some((media) => {
    const open = media.index + media[0].length - 1;
    const applies = media[1]!
      .split(",")
      .some(
        (query) =>
          /\(\s*prefers-color-scheme\s*:\s*dark\s*\)/i.test(query) &&
          !/\b(?:not|print|speech)\b/i.test(query),
      );
    return (
      applies && /\{[^{}]*:[^{}]*\}/.test(plain.slice(open + 1, blockEnd(css, open)))
    );
  });
};

/**
 * A whole Klaviyo tag or variable, closing brackets included. It holds no other
 * opening: `{{ a }{{ b }}` is an unfinished tag, not one long one.
 */
const TEMPLATE_TAG = /\{%(?:(?!\{%|\{\{)[\s\S])*?%\}|\{\{(?:(?!\{%|\{\{)[\s\S])*?\}\}/g;

/**
 * Starts with a Klaviyo template tag or variable, which Klaviyo fills in at send
 * time. One that's never closed (`{{ event.URL }`) is a broken link, not a tag.
 */
const isTemplateTag = (value: string) =>
  value.trimStart().search(TEMPLATE_TAG) === 0 &&
  !/\{%|\{\{/.test(value.replace(TEMPLATE_TAG, ""));

/** Klaviyo's own unsubscribe tag: the only target known to unsubscribe anyone. */
const isUnsubscribeTag = (href: string) =>
  /^\s*\{%-?\s*unsubscribe_link\s*-?%\}\s*$/.test(href);

/** What one group of rules is given, and where it reports. */
interface Rules {
  readonly all: readonly Element[];
  readonly byName: (name: string) => Element[];
  readonly errors: string[];
  readonly warnings: string[];
}

const checkHead = ({ byName, errors }: Rules) => {
  const root = byName("html")[0];
  if (!root?.attribs.lang)
    errors.push('<html> needs a lang attribute (lang="en"), for screen readers.');
  if (!byName("title")[0] || !text(byName("title")[0]!).trim())
    errors.push("<title> is missing or empty; some clients show it in the web view tab.");
};

const checkDarkMode = ({ byName, errors, warnings }: Rules) => {
  const metas = byName("meta");
  const meta = (name: string) =>
    metas.find((m) => m.attribs.name === name)?.attribs.content ?? "";
  if (!/light/.test(meta("color-scheme")) || !/dark/.test(meta("color-scheme")))
    errors.push('<meta name="color-scheme" content="light dark"> is missing.');
  if (!/dark/.test(meta("supported-color-schemes")))
    errors.push(
      '<meta name="supported-color-schemes" content="light dark"> is missing (older Apple Mail).',
    );

  const css = withoutComments(byName("style").map(text).join("\n"));
  if (!stylesDarkMode(css))
    errors.push(
      "No @media (prefers-color-scheme: dark) styles: Apple Mail and Outlook for Mac would show the light design on a dark screen.",
    );
  if (!/\[data-ogsc\]/.test(css))
    warnings.push(
      "No [data-ogsc] styles: Outlook.com and the Outlook apps will pick their own dark-mode text colours.",
    );
};

const checkElements = ({ byName, errors }: Rules) => {
  if (byName("script").length > 0)
    errors.push("<script> never runs in email and gets the message flagged.");
  if (byName("form").length > 0)
    errors.push("<form> doesn't work in most clients; link to the site instead.");

  for (const table of byName("table")) {
    if (table.attribs.role !== "presentation")
      errors.push(
        'Every layout <table> needs role="presentation", or screen readers announce rows and columns.',
      );
  }

  for (const image of byName("img")) {
    const src = image.attribs.src ?? "(no src)";
    if (image.attribs.alt === undefined)
      errors.push(
        `<img src="${src}"> has no alt attribute. Describe it, or alt="" if it's decoration.`,
      );
    if (!image.attribs.width)
      errors.push(
        `<img src="${src}"> needs a width attribute; Outlook for Windows ignores CSS widths.`,
      );
    if (src.startsWith("http:"))
      errors.push(`<img src="${src}"> is http:, which clients block.`);
  }
};

/**
 * Where an email's web links may go. Anywhere else fails the check: add a host
 * here if an email should link to it.
 */
const LINK_HOSTS: readonly string[] = ["www.doublehelixsupplements.co.uk"];

const addressProblem = (href: string): string | null => {
  const url = URL.canParse(href) ? new URL(href) : null;
  // "mailto:" and "tel:" parse, but with nobody to write to or call.
  if (!url || (url.protocol !== "https:" && !url.pathname))
    return `${href} isn't a complete address.`;
  return url.protocol === "https:" && !LINK_HOSTS.includes(url.hostname)
    ? `${href} isn't the public site.`
    : null;
};

/** Where a link goes: nowhere, somewhere a client won't open, or not the public site. */
const hrefProblem = (href: string): string | null => {
  if (!href || href === "#") return null;
  // Klaviyo fills in a template tag's target; its text is still checked.
  if (isTemplateTag(href)) return null;
  if (!/^(https:|mailto:|tel:)/.test(href))
    return `${href} must be https:, mailto: or tel:.`;
  return addressProblem(href);
};

const checkLinks = ({ byName, errors }: Rules) => {
  let unsubscribe = false;
  for (const link of byName("a")) {
    const href = link.attribs.href ?? "";
    if (isUnsubscribeTag(href)) unsubscribe = true;
    if (!href || href === "#")
      errors.push(`A link ("${text(link).trim()}") goes nowhere.`);
    const problem = hrefProblem(href);
    if (problem) errors.push(problem);
    if (
      !text(link).trim() &&
      !elements(link.children).some((e) => e.name === "img" && e.attribs.alt)
    )
      errors.push(`The link to ${href} has no text for screen readers.`);
  }
  if (!unsubscribe)
    errors.push(
      "No unsubscribe link: use {% unsubscribe_link %}. Klaviyo and the law both require one.",
    );
};

const checkInbox = (html: string, { all, errors, warnings }: Rules) => {
  if (!all.some((element) => /\bpreheader\b/.test(element.attribs.class ?? "")))
    warnings.push(
      "No hidden preheader: the inbox preview will show the first words of the body.",
    );

  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > GMAIL_CLIP_BYTES)
    errors.push(`${Math.round(bytes / 1024)} KB: Gmail clips anything over 102 KB.`);
  else if (bytes > GMAIL_CLIP_BYTES * 0.8)
    warnings.push(
      `${Math.round(bytes / 1024)} KB: near Gmail's 102 KB clipping limit (Klaviyo adds tracking too).`,
    );
};

/**
 * The house rules for an email's HTML, from what breaks in real inboxes:
 * dark mode declared and styled, accessible tables and images, links that
 * work, an unsubscribe link, and a size Gmail won't clip.
 */
export const checkStructure = (html: string): CheckResult => {
  const all = elements(parseDocument(html).children);
  const rules: Rules = {
    all,
    byName: (name) => all.filter((element) => element.name === name),
    errors: [],
    warnings: [],
  };
  checkHead(rules);
  checkDarkMode(rules);
  checkElements(rules);
  checkLinks(rules);
  checkInbox(html, rules);
  return { errors: rules.errors, warnings: rules.warnings };
};

/**
 * Features of the HTML and CSS that some target client doesn't support,
 * from caniemail.com. Errors are features not in HANDLED; warnings are
 * partial support, grouped by feature.
 */
export const checkSupport = (html: string): CheckResult => {
  // caniemail reads a @media rule but not the rules inside it, so those are
  // checked as if they stood alone.
  const unwrapped = html.replace(
    /(<style[^>]*>)([\s\S]*?)(<\/style\s*>)/gi,
    (_, open: string, css: string, close: string) =>
      open + withoutMedia(withoutComments(css)) + close,
  );
  // It also compares whole values, so `grid !important` isn't seen as `grid`.
  const issues = [html, unwrapped].map(
    (source) =>
      caniemail({
        clients: [...CLIENTS],
        html: withLowerCaseStyles(source).replace(/\s*!\s*important\b/gi, ""),
      }).issues,
  );
  const group = (kind: "errors" | "warnings") => {
    const clients = new Map<string, Set<string>>();
    for (const [client, list] of issues.flatMap((found) => [...found[kind]]))
      for (const issue of list)
        clients.set(issue.title, (clients.get(issue.title) ?? new Set()).add(client));
    return clients;
  };
  const errors = [...group("errors")]
    .filter(([title]) => !(title in HANDLED))
    .map(
      ([title, clients]) =>
        `${title} isn't supported in ${[...clients].sort().join(", ")}.`,
    );
  const warnings = [...group("warnings")].map(
    ([title, clients]) =>
      `${title}: partial support in ${[...clients].sort().join(", ")}.`,
  );
  return { errors, warnings };
};

/** Both checks together. */
export const checkEmail = (html: string): CheckResult => {
  const structure = checkStructure(html);
  const support = checkSupport(html);
  return {
    errors: [...structure.errors, ...support.errors],
    warnings: [...structure.warnings, ...support.warnings],
  };
};
