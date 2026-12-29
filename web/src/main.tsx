import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/chat.css";
import "./styles/panels.css";
import "./styles/today.css";
import "./styles/signature.css";
import "./styles/xfield-unified.css";
import "./styles/adaptive.css";
// Mode Simple / conversation épurée : chargé toujours, après adaptive.css pour gagner sur le tactile permanent.
import "./components/SimpleMode.css";
import "./styles/phone-bar.css";
// The finished Pixel Close destination styling ships in every build (App.tsx mounts those screens).
import "./styles/destinations.css";
import "./styles/premium.css";
// Direction « B · Atelier clair » (lot 1): the last visual pass, after premium.css.
import "./styles/atelier.css";
import "./styles/rtl.css";
import { startCustomTheme } from "./lib/customtheme";
import { localeReady } from "./i18n";
import { listenForInstallPrompt } from "./lib/installprompt";
import { SERVICE_WORKER_URL } from "./lib/serviceWorker";
import { AppMode, appModeToken } from "./components/AppMode";

// L161: the colour theme the owner applied from a bot's proposal (lib/customtheme.ts).
startCustomTheme();

// The browser's offer to install the web app, kept for the « Installer Ollobu sur ton téléphone » button (AndroidInstall.tsx).
listenForInstallPrompt();

// The service worker only makes the app shell launch offline; it never touches /api/ requests.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(SERVICE_WORKER_URL).catch(() => undefined);
  });
}

const root = document.getElementById("root");
// Development only: the state gallery (?dev=gallery, web/src/dev/Gallery.tsx). `import.meta.env.DEV` is false in a
// production build, so this branch and the gallery's code are left out of it (npm run check:bundle -w web checks).
if (root && import.meta.env.DEV && new URLSearchParams(location.search).get("dev") === "characters") {
  void import("./dev/CharacterReview").then((m) => m.mountCharacterReview(root));
} else if (root && import.meta.env.DEV && new URLSearchParams(location.search).get("dev") === "companion") {
  // An animated companion to touch, click and leave alone (web/src/dev/CompanionPlayground.tsx).
  void import("./dev/CompanionPlayground").then((m) => m.mountCompanionPlayground(root));
} else if (root && import.meta.env.DEV && new URLSearchParams(location.search).get("dev") === "promo") {
  // The promo film, made in code (web/src/dev/promo/, rendered by scripts/promo/render.mjs).
  void import("./dev/promo/PromoFilm").then((m) => m.mountPromo(root));
} else if (root && import.meta.env.DEV && new URLSearchParams(location.search).get("dev") === "gallery") {
  void import("./dev/Gallery").then((m) => m.mountGallery(root));
} else if (root && appModeToken(location.search)) {
  // ART-08: a creation opened alone, as an application (desktop app window or browser tab): components/AppMode.tsx.
  const token = appModeToken(location.search)!;
  void Promise.all([localeReady]).then(() => createRoot(root).render(
    <StrictMode>
      <ErrorBoundary area="app"><AppMode token={token} /></ErrorBoundary>
    </StrictMode>,
  ));
} else if (root) {
  // A language other than French or English is its own file: wait for its texts before the first render (i18n/index.ts).
  void Promise.all([localeReady]).then(() => createRoot(root).render(
    <StrictMode>
      <ErrorBoundary area="app"><App /></ErrorBoundary>
    </StrictMode>,
  ));
}
