"use client";

import Image from "next/image";
import Link from "@/components/link";
import { useEffect, useState } from "react";

const productFamilyPreviews = [
  {
    family: "Bottle / capsules",
    product: "Magnesium Glycinate",
    status: "Active catalogue product",
    image: "bottle-capsules",
    alt: "Magnesium Glycinate bottle concept",
  },
  {
    family: "Powder",
    product: "Creatine Monohydrate",
    status: "Active catalogue product",
    image: "powder-container",
    alt: "Creatine Monohydrate powder tub concept",
  },
  {
    family: "Daily sticks",
    product: "Electrolyte Daily Sticks",
    status: "Draft catalogue concept",
    image: "daily-sticks",
    alt: "Electrolyte Daily Sticks carton and sachets concept",
  },
  {
    family: "Liquid drops",
    product: "Vitamin D3 Liquid Drops",
    status: "Draft catalogue concept",
    image: "liquid-drops",
    alt: "Vitamin D3 Liquid Drops amber bottle concept",
  },
  {
    family: "Accessory",
    product: "Double Helix Shaker",
    status: "Active catalogue product",
    image: "accessory-set",
    alt: "Double Helix shaker concept",
  },
] as const;

export const ThemeTransitionDemo = () => {
  const [dark, setDark] = useState(false);
  const [duration, setDuration] = useState(450);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.transitionDemoTheme = "light";
    return () => {
      delete root.dataset.transitionDemoTheme;
      root.style.removeProperty("--demo-transition-duration");
    };
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    document.documentElement.style.setProperty(
      "--demo-transition-duration",
      `${duration}ms`,
    );
    document.documentElement.dataset.transitionDemoTheme = next ? "dark" : "light";
    setDark(next);
  };

  return (
    <div className="theme-transition-demo space-y-12">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-foreground-muted">
            Double Helix / Design preview
          </p>
          <h1 className="mt-2 text-2xl font-medium">
            A different light. The same essentials.
          </h1>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={dark}
          className="rounded-full border border-border bg-surface-muted px-6 py-3 font-medium focus-visible:outline-offset-4"
        >
          {dark ? "☀ Switch to light" : "☾ Switch to dark"}
        </button>
      </div>

      <div className="grid items-center gap-8 md:grid-cols-2">
        <div className="demo-packshot relative overflow-hidden rounded-2xl">
          <Image
            src="/theme-transition/thin-slab-light.webp"
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 500px"
            className="object-cover"
            priority
          />
          <Image
            src="/theme-transition/thin-slab-dark.webp"
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 500px"
            className="demo-stone-dark object-cover"
            priority
          />
          <span className="demo-scene-fill" aria-hidden="true" />
          <div className="demo-bottle relative z-10">
            <Image
              src="/theme-transition/magnesium-refined.webp"
              alt="Porcelain Double Helix Magnesium Glycinate bottle with an ink cap and glossy vermilion band"
              width={1254}
              height={1254}
              sizes="(max-width: 768px) 100vw, 500px"
              className="h-auto w-full"
              priority
            />
            <span
              className="demo-bottle-lighting demo-bottle-directional"
              aria-hidden="true"
            />
            <span
              className="demo-bottle-lighting demo-bottle-key-light"
              aria-hidden="true"
            />
            <span
              className="demo-bottle-lighting demo-bottle-bounce"
              aria-hidden="true"
            />
          </div>
        </div>
        <div className="space-y-6">
          <p className="font-mono text-xs uppercase tracking-widest text-demo-accent">
            Daily Essentials
          </p>
          <h2 className="text-4xl font-medium tracking-tight md:text-5xl">
            Magnesium
            <br />
            Glycinate
          </h2>
          <p className="max-w-md text-lg text-foreground-muted">
            Considered details, in every light. The porcelain bottle stays exactly where
            it is as the page moves between warm light and soft charcoal.
          </p>
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="rounded-full border border-border px-4 py-2">Capsules</span>
            <span className="rounded-full border border-border px-4 py-2">
              Porcelain / Ink
            </span>
          </div>
          <Link
            href="/products/magnesium-glycinate"
            className="inline-flex rounded-full bg-foreground px-6 py-3 font-medium text-surface"
          >
            Explore the product →
          </Link>
          <fieldset className="border-t border-border pt-6">
            <legend className="pt-6 text-sm font-medium">Transition speed</legend>
            <div className="mt-3 flex flex-wrap gap-4">
              {[250, 450, 800].map((speed) => (
                <label
                  key={speed}
                  className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
                >
                  <input
                    type="radio"
                    name="transition-speed"
                    value={speed}
                    checked={duration === speed}
                    onChange={() => setDuration(speed)}
                  />
                  {speed} ms
                </label>
              ))}
            </div>
          </fieldset>
          <p role="status" className="text-sm text-foreground-muted">
            {dark ? "Dark" : "Light"} stone · Same bottle, crossfading backgrounds.
          </p>
        </div>
      </div>

      <section className="space-y-6 border-t border-border pt-10">
        <div className="max-w-2xl space-y-2">
          <p className="font-mono text-xs uppercase tracking-widest text-demo-accent">
            Product family check
          </p>
          <h2 className="text-3xl font-medium tracking-tight">
            One representative pack for each format.
          </h2>
          <p className="text-foreground-muted">
            The same transparent cutout sits on both stone scenes. These working picks
            cover the five main pack families before we build full product galleries.
          </p>
        </div>
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {productFamilyPreviews.map((preview) => (
            <article
              key={preview.family}
              className="rounded-2xl border border-border bg-surface p-4"
            >
              <div className="grid grid-cols-2 gap-3">
                {[
                  { mode: "Light", scene: "thin-slab-light.webp" },
                  { mode: "Dark", scene: "thin-slab-dark.webp" },
                ].map(({ mode, scene }) => (
                  <div key={mode}>
                    <div className="relative aspect-square overflow-hidden rounded-lg">
                      <Image
                        src={`/theme-transition/${scene}`}
                        alt=""
                        fill
                        sizes="(max-width: 640px) 40vw, 220px"
                        className="object-cover"
                      />
                      <Image
                        src={`/theme-transition/product-family-templates/transparent/${preview.image}.webp`}
                        alt={preview.alt}
                        fill
                        sizes="(max-width: 640px) 40vw, 220px"
                        className="object-contain p-2"
                      />
                    </div>
                    <p className="mt-2 text-center text-xs text-foreground-muted">
                      {mode} stone
                    </p>
                  </div>
                ))}
              </div>
              <p className="mt-4 font-mono text-xs uppercase tracking-widest text-demo-accent">
                {preview.family}
              </p>
              <h3 className="mt-1 text-lg font-medium">{preview.product}</h3>
              <p className="mt-1 text-sm text-foreground-muted">{preview.status}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="grid items-center gap-8 border-t border-border pt-10 md:grid-cols-2">
        <Image
          src="/theme-transition/lifestyle.webp"
          alt="Double Helix supplements photographed in a sunlit kitchen"
          width={1536}
          height={1024}
          sizes="(max-width: 768px) 100vw, 500px"
          className="h-auto w-full rounded-2xl"
        />
        <div className="space-y-4">
          <p className="font-mono text-xs uppercase tracking-widest text-demo-accent">
            Your daily rhythm
          </p>
          <h2 className="text-3xl font-medium">Life stays in full colour.</h2>
          <p className="text-foreground-muted">
            Lifestyle photography stays unchanged in both modes. Only the page around it
            changes, keeping the atmosphere and colours of the original photograph.
          </p>
        </div>
      </section>
      <p className="border-t border-border pt-6 text-xs text-foreground-muted">
        Visual demo only. Packaging is concept artwork. Your system’s reduced-motion
        preference disables the transition.
      </p>
    </div>
  );
};
