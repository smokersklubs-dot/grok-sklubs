import { useEffect, useState } from "react";

/** The layouts of the shell (docs/experience/MISE-EN-OEUVRE.md, « Mise en page »): phone ≤ 720 px, tablet 721–1099 px. */
export const PHONE_QUERY = "(max-width: 720px)";
export const TABLET_QUERY = "(min-width: 721px) and (max-width: 1099px)";

/** Whether a media query matches now, kept up to date. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(query).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(query);
    const change = () => setOn(mq.matches);
    change();
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, [query]);
  return on;
}

/** A tablet: the sidebar is the compact rail; expanding it lays it over the page. */
export const useTablet = (): boolean => useMedia(TABLET_QUERY);
