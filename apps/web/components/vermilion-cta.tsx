"use client";

import { useEffect, useRef, type PointerEvent } from "react";

interface VermilionCtaProps {
  readonly oneTimeLabel: string;
  readonly subscribeLabel?: string;
  readonly subCaption?: string;
  readonly isSubscribe?: boolean;
  readonly disabled?: boolean;
  readonly pending?: boolean;
  readonly pendingLabel?: string;
  readonly unavailableLabel?: string;
  readonly confirmedLabel?: string;
  /** Incrementing token from the parent action that triggers the B4 -> R4 cycle. */
  readonly confirmedToken?: number;
  readonly type?: "button" | "submit";
  readonly onClick?: () => void;
  readonly className?: string;
}

const easeOutExpo = (x: number): number => (x === 1 ? 1 : 1 - 2 ** (-10 * x));
const easeOutCubic = (x: number): number => 1 - (1 - x) ** 3;
const clamp = (x: number): number => Math.max(0, Math.min(1, x));

/**
 * Locked 2A Signature Brushed Vermilion Foil primary action button.
 *
 * Implements Combo (1+4+6) ambient metallic sheen + T4 Editorial Two-Line Stack
 * when toggling between one-time and subscription + B4 Soft Ink-Bleed IN and
 * R4 Vertical Slot-Roll OUT when a cart addition is confirmed. Animation state
 * drives the button DOM directly via refs so 60fps frames trigger zero React
 * re-renders, and `prefers-reduced-motion` skips the animated flood cleanly.
 */
export const VermilionCta = ({
  oneTimeLabel,
  subscribeLabel,
  subCaption,
  isSubscribe = false,
  disabled = false,
  pending = false,
  pendingLabel = "Adding…",
  unavailableLabel,
  confirmedLabel = "Added to cart",
  confirmedToken = 0,
  type = "submit",
  onClick,
  className = "",
}: VermilionCtaProps) => {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const waveRef = useRef<HTMLSpanElement | null>(null);
  const defRef = useRef<HTMLSpanElement | null>(null);
  const addedRef = useRef<HTMLSpanElement | null>(null);
  const checkRef = useRef<SVGPathElement | null>(null);
  const lastTapRef = useRef<{ readonly x: number; readonly y: number } | null>(null);
  const lastCtaKeyRef = useRef<string>("");
  const lastConfirmedRef = useRef<number>(confirmedToken);

  const effectiveSub = Boolean(isSubscribe && subscribeLabel);
  const ctaKey = `${effectiveSub ? "sub" : "one"}|${oneTimeLabel}|${subscribeLabel ?? ""}|${subCaption ?? ""}`;

  // #6 One-shot diagonal sheen sweep whenever price or purchase plan changes.
  useEffect(() => {
    if (!lastCtaKeyRef.current) {
      lastCtaKeyRef.current = ctaKey;
      return;
    }
    if (ctaKey === lastCtaKeyRef.current) return;
    lastCtaKeyRef.current = ctaKey;

    const btn = btnRef.current;
    if (!btn || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    btn.classList.remove("is-flashing");
    // Force a reflow so restarting the transition on rapid taps always sweeps.
    void btn.offsetWidth;
    btn.classList.add("is-flashing");
    const timer = window.setTimeout(() => btn.classList.remove("is-flashing"), 640);
    return () => {
      window.clearTimeout(timer);
      btn.classList.remove("is-flashing");
    };
  }, [ctaKey]);

  // B4 Soft Ink-Bleed IN -> Hold -> R4 Vertical Slot-Roll OUT on confirmed add.
  useEffect(() => {
    if (confirmedToken === 0 || confirmedToken === lastConfirmedRef.current) return;
    lastConfirmedRef.current = confirmedToken;

    const btn = btnRef.current;
    const wave = waveRef.current;
    const def = defRef.current;
    const added = addedRef.current;
    const check = checkRef.current;
    if (!btn || !wave || !def || !added || !check) return;

    const resetVisuals = () => {
      btn.classList.remove("is-confirmed", "is-cycling");
      wave.style.transform = "scale(0)";
      wave.style.opacity = "1";
      def.style.opacity = "1";
      def.style.transform = "";
      added.style.opacity = "0";
      added.style.transform = "";
      added.setAttribute("aria-hidden", "true");
      check.style.strokeDashoffset = "26";
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      btn.classList.add("is-confirmed");
      def.style.opacity = "0";
      added.style.opacity = "1";
      added.setAttribute("aria-hidden", "false");
      check.style.strokeDashoffset = "0";
      const timer = window.setTimeout(resetVisuals, 1100);
      return () => {
        window.clearTimeout(timer);
        resetVisuals();
      };
    }

    const rect = btn.getBoundingClientRect();
    const rx = lastTapRef.current?.x ?? rect.width * 0.55;
    const ry = lastTapRef.current?.y ?? rect.height * 0.5;
    btn.style.setProperty("--rx", `${rx}px`);
    btn.style.setProperty("--ry", `${ry}px`);
    btn.classList.add("is-cycling");

    const dIn = 520;
    const dHold = 880;
    const dOut = 480;
    const total = dIn + dHold + dOut;
    const maxScale = 52;
    const t0 = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - t0;
      if (elapsed >= total) {
        resetVisuals();
        return;
      }

      if (elapsed < dIn) {
        const p = elapsed / dIn;
        wave.style.opacity = "1";
        wave.style.transform = `scale(${(easeOutExpo(p) * maxScale).toFixed(2)})`;
        def.style.opacity = (1 - clamp(p * 2.1)).toFixed(2);
        const ap = clamp((p - 0.3) / 0.45);
        added.style.opacity = ap.toFixed(2);
        added.style.transform = `scale(${(0.92 + 0.08 * ap).toFixed(3)})`;
        added.setAttribute("aria-hidden", ap > 0.2 ? "false" : "true");
        check.style.strokeDashoffset = (26 * (1 - clamp((p - 0.34) / 0.42))).toFixed(1);
        btn.classList.toggle("is-confirmed", p > 0.55);
      } else if (elapsed < dIn + dHold) {
        wave.style.transform = `scale(${maxScale})`;
        def.style.opacity = "0";
        added.style.opacity = "1";
        added.style.transform = "scale(1)";
        added.setAttribute("aria-hidden", "false");
        check.style.strokeDashoffset = "0";
        btn.classList.add("is-confirmed");
      } else {
        const p = (elapsed - dIn - dHold) / dOut;
        const ep = easeOutCubic(p);
        wave.style.opacity = (1 - ep).toFixed(2);
        added.style.opacity = (1 - ep).toFixed(2);
        added.style.transform = `translateY(${(ep * 20).toFixed(1)}px)`;
        def.style.opacity = ep.toFixed(2);
        def.style.transform = `translateY(${((ep - 1) * 20).toFixed(1)}px)`;
        if (p > 0.45) {
          btn.classList.remove("is-confirmed");
          added.setAttribute("aria-hidden", "true");
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      resetVisuals();
    };
  }, [confirmedToken]);

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    lastTapRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  };

  const showSimpleLabel = pending || Boolean(unavailableLabel);
  const simpleText = pending ? pendingLabel : (unavailableLabel ?? oneTimeLabel);

  const classes = [
    "dh-vermilion-cta",
    effectiveSub && !showSimpleLabel ? "is-sub" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      ref={btnRef}
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      onPointerDown={handlePointerDown}
      onClick={onClick}
      className={classes}
    >
      <span aria-hidden className="dh-vermilion-sheen" />
      <span aria-hidden ref={waveRef} className="dh-b4-wave" />

      <span ref={defRef} className="dh-cta-default">
        {showSimpleLabel ? (
          <span>{simpleText}</span>
        ) : subscribeLabel ? (
          <>
            <span className="dh-t4-main">
              <span className="dh-slot-box">
                <span className="dh-slot-track">
                  <span className="dh-slot-item">{oneTimeLabel}</span>
                  <span className="dh-slot-item">{subscribeLabel}</span>
                </span>
              </span>
            </span>
            <span className="dh-t4-sub" aria-hidden={!effectiveSub}>
              {subCaption ?? ""}
            </span>
          </>
        ) : (
          <span>{oneTimeLabel}</span>
        )}
      </span>

      <span ref={addedRef} className="dh-cta-added" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path
            ref={checkRef}
            d="M5 13l4 4L19 7"
            strokeDasharray="26"
            strokeDashoffset="26"
          />
        </svg>
        <span>{confirmedLabel}</span>
      </span>
    </button>
  );
};
