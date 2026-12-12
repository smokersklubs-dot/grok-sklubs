import { useEffect } from "react";
import { useT } from "../i18n";
import { AuthBrand } from "./SignIn";
import { isWorkPath } from "../../../server/src/clientshared/workpaths";

/**
 * Audit 14: an address the app does not have (a mistyped or outdated link) shows a real « page introuvable », not the
 * sign-in page as if nothing were wrong. The server answers it with the 404 status too (server/src/index.ts).
 */
export function NotFound() {
  const t = useT();
  useEffect(() => { document.title = `${t("notFound.title")} · Sklubot`; }, [t]);
  // Resolver paths (/missions/<id>…) are real app addresses opened by useRouteSync in the shell, never a 404.
  if (isWorkPath(window.location.pathname)) return null;
  return (
    <main className="signin auth">
      <div className="auth-glow" aria-hidden="true" />
      <div className="signin-card auth-card">
        <AuthBrand />
        <h1>{t("notFound.title")}</h1>
        <p className="muted">{t("notFound.text")}</p>
        <a className="btn btn-primary" href="/">{t("notFound.home")}</a>
      </div>
    </main>
  );
}

/** The addresses the app itself shows (everything else of the server is its own routes, answered before the app). */
export const isAppPath = (path: string): boolean => ["", "/index.html", "/telecharger"].includes(path.replace(/\/+$/, "")) || isWorkPath(path);
