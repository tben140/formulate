# AGENTS.md — apps/theme

Rules specific to the Liquid theme. The root [`AGENTS.md`](../../AGENTS.md)
applies as well; this file only records what is different here.

Background: [`docs/surface-theme.md`](../../docs/surface-theme.md).

## There is no build step, and that is the design

Shopify CLI serves `assets/` as-is. Horizon — Shopify's own theme — ships 81
JavaScript files with no `package.json` and no `tsconfig`, and this theme matches
that.

Consequences you must not quietly undo:

- **Do not add a bundler.** No Vite, no esbuild, no rollup. Bare specifiers like
  `@theme/component` are resolved by a **browser import map**, not a module
  graph.
- ⚠️ **Load every module through the import map, from the single entry
  `<script type="module">` in `snippets/scripts.liquid`.** Never go back to one
  `<script type="module" src="{{ 'x.js' | asset_url }}">` per component. Under
  `shopify theme dev` the `src` attribute is rewritten to the local proxy
  (`http://127.0.0.1:9292/cdn/...`) while the import map keeps the
  protocol-relative CDN host (`//shop.myshopify.com/cdn/...`). Two URLs for one
  file means the browser evaluates it twice, the second
  `customElements.define()` throws `NotSupportedError`, and that aborts
  whichever module triggered the re-evaluation. The symptom is _unrelated_
  components silently failing to upgrade, with nothing in the console naming the
  cause.
- **Do not write TypeScript.** Types come from **JSDoc**, checked by
  `tsc --noEmit --checkJs`. This gives real type safety, including generics, while
  shipping plain JavaScript that needs no compilation.
- **Lit is the one library, for the routine quiz only (SHO-215).** Its own
  published modules (`lit-element.js`, `lit-html.js`, `reactive-element.js`,
  `css-tag.js`) and `routine-quiz-core.js` (packages/shopify's scorer with
  types stripped) are copied into `assets/` by `scripts/sync-vendor.mjs`:
  copied, not bundled, and committed, like the tokens. Never hand-edit them.
  Lit loads only on the `page.routine` template. Use it where the browser has
  to build the HTML from data (the quiz's results); anything Liquid can render
  stays a `Component` that enhances Liquid's markup.
- **`assets/tokens.css` is committed and generated.** Never hand-edit it.
  Regenerate with `pnpm --filter @formulate/theme build`, which copies the output
  of `packages/tokens`. It is committed so `shopify theme dev` works for anyone
  who never runs this repository's tooling — that is a requirement, not an
  oversight.

## Every Shopify CLI command needs `--path .`

Without it the CLI walks up to the monorepo root looking for a theme. Theme check
then inspects 183 files and reports existing assets as missing. Every script in
`package.json` already carries the flag; keep it on anything new.

`@shopify/cli` is a **devDependency**, pinned to 5.0.1 (SHO-196). 5.0 changed the theme
commands' JSON (one result document on stdout, theme IDs as strings) and can stop for a
browser identity check; `.github/workflows/lighthouse-theme.yml` reads the 5.0 output.
Do not rely on a global
Homebrew install — a clean CI runner has none, and that turned CI red once
already. `pnpm` places the local `node_modules/.bin` first on `PATH`, so scripts
resolve the pinned binary.

## The storefront password

Development stores are **always** password protected. "Restrict access to
visitors with the password" is greyed out and cannot be disabled until the store
moves to a paid plan or is transferred to a merchant.

So `dev`, `push` and `pull` all need `SHOPIFY_FLAG_STORE_PASSWORD`, which the CLI
reads from the process environment but does not load from `.env` files for theme
commands. `scripts/with-env.sh` loads `apps/theme/.env.local` and then `exec`s the
command.

- ⚠️ **Never type the password into a CLI flag, a file, or a form.** It goes in
  the gitignored `.env.local` only, and the user puts it there.
- **`lint` deliberately does not use the wrapper.** Theme check is static and
  needs no store access, so CI stays secret-free. Do not wrap it.

## Web components

`assets/component.js` is the base class. Two things it provides, both worth
preserving:

1. **Ref collection**, which **skips refs belonging to nested components**.
   Without that check a nested component silently steals its parent's refs and
   both break.
2. **An `AbortSignal` tied to element lifetime**, so listeners clean themselves
   up and `disconnectedCallback` stays a one-liner. Use it — do not hand-remove
   listeners.

`noImplicitOverride` is on, so `connectedCallback` and friends need an
`@override` JSDoc tag when overriding the base class.

Everything is **progressive enhancement**. The first product image renders with
no JavaScript at all. A component that leaves the page broken until it hydrates
is not acceptable here.

## Composition and contracts

- **Templates are JSON; sections own a page region; theme blocks (`blocks/`)
  are what merchants add and reorder inside a section; snippets are shared
  markup that merchants never see.** A new piece that a merchant should
  place, hide or reorder is a theme block, rendered with
  `{% content_for 'blocks' %}`; anything else is a snippet. Don't add section
  blocks (defined inside a section's schema): they can't be reused, can't nest
  and can't sit beside theme blocks in one section.
- **Every snippet and every block opens with `{% doc %}`** (LiquidDoc): what
  it renders, why, and an `@param` for each input, with its type and `[name]`
  for optional ones. Theme Check reads these, so a missing or misspelt
  argument at a `render` call is caught before review. The comment is the
  contract: update it in the same change as the parameters.
- **Copy belongs in `locales/`**, read with `| t`; schema labels with
  `t:` keys in `locales/en.default.schema.json`.

## Styling

Every value must resolve to a custom property from `assets/tokens.css`. A literal
colour or spacing value in a `{% stylesheet %}` block is a token that should
exist — add it to `packages/tokens/src/tokens.ts`, which also moves the other two
surfaces.

Two Liquid-specific constraints:

- **A snippet cannot own a `{% stylesheet %}` block.** Styles for shared snippets
  (`snippets/product-grid.liquid`) live in `assets/critical.css`.
- **`.container` needs `width: 100%`.** Shopify wraps sections in
  `.shopify-section`, styled `display: grid`, and a grid child with
  `margin-inline: auto` and `width: auto` shrinks to fit its content rather than
  filling then capping. Removing `width: 100%` collapses narrow pages to a
  content-width column while wide pages keep looking correct — so it fails
  silently in exactly the places nobody checks.

For schema-driven styling, follow the skeleton's convention: single CSS property
→ a CSS variable set inline from `block.settings`; multiple properties → a
modifier class.

## Parity

Layout values are matched against `apps/web`, verified rather than eyeballed:
container 1024px, padding-inline 16px, padding-block 32px, nav 16px, wordmark
18px/600, border 1px `#e2e8f0`.

The theme **does not use `packages/shopify`.** Data comes from Liquid,
server-side. Do not add client-side Storefront API calls to fetch what
`collection.products` already provides — see
[ADR 0005](../../docs/adr/0005-parity-means-design-not-data.md).

That ADR also explains why this surface shows **6** products where web and mobile
show 7. It is sales-channel publication, not drift. Do not "fix" it.

## Klaviyo

The app embed in `config/settings_data.json` loads `klaviyo.js` and emits
`Viewed Product` automatically, reading Shopify's `window.meta`. None of that is
our code, and it is why the headless surfaces have to reproduce these payloads
by hand rather than invent their own.

⚠️ **The embed is not enough on its own.** Klaviyo caches events for an
anonymous visitor and transmits none of them, and the embed provides no way to
identify anyone — so the automatic tracking collects nothing until the footer
email capture form succeeds. This surface needs identification exactly as much
as the headless ones do, which is the opposite of the intuition.

`assets/email-capture.js` duplicates the logic in
`packages/analytics/src/subscribe.ts`, including the pinned `revision`. It has
to: there is no build step here, so a TypeScript workspace package cannot be
imported. **Change one, change the other.** Same boundary as the cart.

Push to `_learnq`, never to `window.klaviyo` — the latter is owned by
`klaviyo.js`, and pushing to it silently does nothing.

⚠️ Never test with an `@example.com` address. Klaviyo discards addresses it
judges fake and returns `202` regardless. `klaviyo_list_id` must also be a
**list**, never a segment — Klaviyo's URL reads `/list/` for both. See
[`docs/integration-klaviyo.md`](../../docs/integration-klaviyo.md).

## ⚠️ Theme settings are direct children of `current`

In `config/settings_data.json` there is **no `settings` object** to nest them
in. `blocks` is a reserved key that sits _alongside_ the settings, which makes
it look like a sibling of some wrapper. It is not:

```jsonc
{ "current": { "my_setting": "value", "blocks": { … } } }   // correct
{ "current": { "settings": { "my_setting": "value" } } }    // resolves to nothing
```

The wrong shape pushes without complaint, passes `theme check`, and round-trips
through the Admin API unchanged — so every check says the value is on the store.
Liquid then resolves `settings.my_setting` to `blank`, and a `{% if %}` guarding
on it renders empty with no error anywhere.

Diagnose it by reading the **rendered HTML**, not the file: an `{% if %}` that
collapsed to whitespace is the signal. `window.Shopify.theme.id` confirms which
theme you are actually looking at, which rules out the other likely cause.

## Verification

`shopify theme check` must report **no offenses**.

For anything visual, look at the rendered page. A gallery bug shipped here with a
completely correct DOM — right buttons, right positions, right ARIA — and was
only visible in the pixels: unselected thumbnails had a transparent border, so on
white product photography they were indistinguishable from the background.

### Tests

- `pnpm --filter @formulate/theme test`: Vitest in jsdom, one file per custom
  element in `tests/`, outside the folders the Shopify CLI uploads. Plain
  JavaScript, like the assets. `@theme/*` resolves to `assets/` as the import
  map does. The markup in each test mirrors its Liquid: keep the two in step
  when a `ref` or `data-` attribute changes.
- `pnpm --filter @formulate/theme test:e2e`: Playwright against a pushed
  theme: the axe scans and the shopper journeys (`e2e/journeys.spec.ts`). CI
  runs the axe scans on every theme PR against a temporary theme. The
  journeys run only when the "Accessibility (theme)" workflow is started by
  hand, which sets `THEME_JOURNEYS=1`: from CI runners, Shopify rate-limits
  cart requests.
- Translation keys are Theme Check's (`TranslationKeyExists`); theme-wide
  settings are `scripts/check-settings.mjs`'s.
