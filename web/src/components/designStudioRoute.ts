import { lazy, type ComponentType } from "react";

/**
 * Design Studio (`?view=design`): the studio's own screen, web/src/components/design/DesignStudio.tsx (named export
 * DesignStudio, its own CSS), loaded in its own chunk like the workflow and social studios. It is built on its own
 * branch (claude/design-studio): through import.meta.glob this branch builds with or without it, and once the file is
 * merged the route and the « Production » entry use it — until then the honest « à venir » page (StudioHub.tsx) shows.
 */
const loaders = import.meta.glob<{ DesignStudio: ComponentType }>("./design/DesignStudio.tsx");
const load = loaders["./design/DesignStudio.tsx"];

export const DesignStudio: ComponentType | null = load ? lazy(() => load().then((m) => ({ default: m.DesignStudio }))) : null;
