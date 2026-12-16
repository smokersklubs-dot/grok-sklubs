/**
 * The launch film in the landing page's hero (Landing.tsx): only its poster loads with the page; the video itself
 * (web/public/promo/, rendered in code by scripts/promo/render.mjs, no sound, French captions burned in) loads on the
 * first click — WebM first, MP4 for Safari. A visitor whose browser language is English gets the English cut.
 */
import { useState } from "react";
import { useLocale, useT } from "../i18n";
import { Icon } from "./Icon";

export const FILM = {
  poster: "/promo/h/telecharger-1600.webp",
  webm: "/promo/sklubot-promo.webm",
  mp4: "/promo/sklubot-promo.mp4",
  mp4En: "/promo/sklubot-promo-en.mp4",
  vertical: "/promo/sklubot-promo-vertical.mp4",
  seconds: 54,
};

export function LandingFilm() {
  const t = useT();
  const locale = useLocale();
  const [playing, setPlaying] = useState(false);
  const label = t("ln.film.label", { n: FILM.seconds });
  return (
    <figure className="ln-film">
      {playing ? (
        <video className="ln-film-media" controls autoPlay muted playsInline poster={FILM.poster} aria-label={label} width={1920} height={1080}>
          {locale === "fr" && <source src={FILM.webm} type="video/webm" />}
          <source src={locale === "fr" ? FILM.mp4 : FILM.mp4En} type="video/mp4" />
          <a href={FILM.mp4}>{t("lp.video.fallback")}</a>
        </video>
      ) : (
        <button type="button" className="ln-film-poster" onClick={() => setPlaying(true)} aria-label={`${t("ln.film.play", { n: FILM.seconds })} — ${label}`}>
          <img className="ln-film-media" src={FILM.poster} srcSet="/promo/h/telecharger-960.webp 960w, /promo/h/telecharger-1600.webp 1600w" sizes="(min-width: 1200px) 1100px, 100vw" alt="" width={1600} height={905} loading="lazy" decoding="async" />
          <span className="ln-film-play" aria-hidden="true"><span className="ln-film-disc"><Icon name="play" size={26} /></span><span>{t("ln.film.play", { n: FILM.seconds })}</span></span>
        </button>
      )}
      <figcaption className="ln-film-cap">
        <span>{t("ln.film.note")}</span>
        <a href={FILM.vertical}>{t("ln.film.vertical")}</a>
      </figcaption>
    </figure>
  );
}
