/**
 * The public pages' illustrations (palette H « Noir Électrique », generated for Sklubot and owned by it), served from
 * web/public/promo/h/ as AVIF then WebP, each at a few widths (made with sharp from the PNG masters). Every picture
 * gives its width and height (no layout shift) and loads lazily unless it is the hero, which loads eagerly with
 * fetchpriority="high". The hero has a phone version (9:16) below 600 px.
 *
 * HERO_LOOP: the hero's muted ambient loop (7 s, its seam crossfaded; WebM VP9 then MP4 H.264, each under 1 MB). It only
 * loads for a visitor on a screen of 600 px or more who has asked neither for reduced motion nor for Save-Data; everyone
 * else keeps the picture (the phone version under 600 px), which is also its poster. Served with a week of cache
 * (server/src/index.ts, "/promo/*"); the CSP allows media from 'self' (server/src/hardening.ts).
 */
import { useEffect, useState } from "react";
import { reducedMotion } from "./PublicChrome";

type Art = "hero" | "hero-mobile" | "telecharger" | "pepite" | "galerie";
const WIDTHS: Record<Art, number[]> = {
  hero: [640, 960, 1280, 1920],
  "hero-mobile": [430, 640, 828],
  telecharger: [640, 960, 1600],
  pepite: [400, 640, 960],
  galerie: [640, 960, 1600],
};
/** The masters' proportions (2688 × 1520, its phone version 1520 × 2688, the pépite square). */
const RATIO: Record<Art, [number, number]> = { hero: [2688, 1520], "hero-mobile": [1520, 2688], telecharger: [2688, 1520], pepite: [1, 1], galerie: [2688, 1520] };

const srcset = (art: Art, ext: "avif" | "webp") => WIDTHS[art].map((w) => `/promo/h/${art}-${w}.${ext} ${w}w`).join(", ");

/** One of the illustrations, as a <picture>. `sizes` says how wide it is drawn. */
export function PromoArt({ art, alt, sizes, eager = false, className }: { art: Art; alt: string; sizes: string; eager?: boolean; className?: string }) {
  const widest = WIDTHS[art][WIDTHS[art].length - 1];
  const [rw, rh] = RATIO[art];
  return (
    <picture className={className}>
      <source type="image/avif" srcSet={srcset(art, "avif")} sizes={sizes} />
      <source type="image/webp" srcSet={srcset(art, "webp")} sizes={sizes} />
      <img src={`/promo/h/${art}-${WIDTHS[art][1]}.webp`} width={widest} height={Math.round((widest * rh) / rw)} alt={alt}
        loading={eager ? "eager" : "lazy"} decoding={eager ? "sync" : "async"} fetchPriority={eager ? "high" : "auto"} />
    </picture>
  );
}

/** The hero picture: the phone version (9:16) under 600 px, the wide one above. */
export function HeroArt({ alt, className }: { alt: string; className?: string }) {
  return (
    <picture className={className}>
      <source type="image/avif" media="(max-width: 599px)" srcSet={srcset("hero-mobile", "avif")} sizes="100vw" />
      <source type="image/webp" media="(max-width: 599px)" srcSet={srcset("hero-mobile", "webp")} sizes="100vw" />
      <source type="image/avif" srcSet={srcset("hero", "avif")} sizes="(min-width: 1200px) 1180px, 100vw" />
      <source type="image/webp" srcSet={srcset("hero", "webp")} sizes="(min-width: 1200px) 1180px, 100vw" />
      <img src="/promo/h/hero-1280.webp" width={1920} height={1086} alt={alt} loading="eager" decoding="sync" fetchPriority="high" />
    </picture>
  );
}

/** The ambient clip of the hero (null to keep the picture for everyone). */
export const HERO_LOOP: { webm?: string; mp4?: string } | null = { webm: "/promo/h/hero-loop.webm", mp4: "/promo/h/hero-loop.mp4" };

/** Whether the hero clip may play: there is one, the screen is 600 px wide or more, and the visitor wants neither
 * reduced motion nor reduced data. Re-checked when the window crosses 600 px or the motion setting changes. */
export function useHeroLoop(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!HERO_LOOP || typeof matchMedia !== "function") return;
    const wide = matchMedia("(min-width: 600px)");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const check = () => {
      const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
      setOk(wide.matches && !calm.matches && !saveData && !reducedMotion());
    };
    check();
    wide.addEventListener("change", check);
    calm.addEventListener("change", check);
    return () => { wide.removeEventListener("change", check); calm.removeEventListener("change", check); };
  }, []);
  return ok;
}

/** The hero clip, muted and looping, laid over the hero picture (its poster) and faded in once it really plays, so
 * nothing jumps. Decorative: the picture under it keeps the description. */
export function HeroLoop() {
  const [playing, setPlaying] = useState(false);
  if (!HERO_LOOP) return null;
  return (
    <video className={`ln-hero-loop${playing ? " is-playing" : ""}`} autoPlay muted loop playsInline preload="auto" poster="/promo/h/hero-1280.webp"
      aria-hidden="true" tabIndex={-1} width={1280} height={720} onPlaying={() => setPlaying(true)}>
      {HERO_LOOP.webm && <source src={HERO_LOOP.webm} type="video/webm" />}
      {HERO_LOOP.mp4 && <source src={HERO_LOOP.mp4} type="video/mp4" />}
    </video>
  );
}
