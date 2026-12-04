# Theme transition preview

Open `/demo/theme-transition` in the Next.js app. This is a web-only design
experiment requested for review, rather than a rollout to the other surfaces.
The existing storefront shell is included so its colours can be assessed too.

The page starts in light mode and offers 250, 450 and 800 ms colour transitions.
It uses one transparent product image over crossfading warm limestone and
charcoal-stone slab scenes, plus one unchanged lifestyle photograph. Each
theme uses its photographed slab scene as a single image, keeping the original
natural perspective and material together with the bottle.
Diffuse scene fill reduces the window-shadow contrast while a masked upper-left
key follows its light direction on the bottle. A tight curved contact shadow
anchors the base; the softer cast shadow extends towards the back-right of the
block. Lighting layers fade in synchrony with the theme, including reduced-motion
handling, and leave the underlying label artwork unchanged.
The product bitmap stays fixed, with alpha-masked directional shading and warm
reflected-light layers that fade with the backgrounds. Contact and cast shadows
share its base position. The lifestyle photograph is not altered. Reduced
motion disables the transition. Leaving the page removes its document palette
override. No preference is persisted by this temporary preview.

The refined bottle concept uses a neutral charcoal cap and the approved angled
helix direction. WebP delivery assets preserve the bottle's alpha channel;
the same WebP is also the lighting mask, keeping the layers aligned. PNG sources
are retained alongside the delivery versions. Production labels should still
use the vector master rather than treating generated typography as print artwork.

The artwork is illustrative packaging. The inherited product link opens the
normal catalogue page; this preview does not change products, cart behaviour
or Shopify data. The demo route is marked noindex.

Palette candidates live in the shared token source. Generated token CSS is
rebuilt and synced to the theme, although only this route uses the candidates.

Run from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @formulate/web dev
```

Verification: `pnpm turbo lint typecheck build`; browser checks at desktop and
390 px mobile widths, constant packshot bounds/source across a theme change,
intermediate background colour during the fade, and a zero-duration transition
with reduced motion enabled.
