/**
 * Design Studio (DS02) — the studios of the gallery and their starting templates. Templates are Sklubot's own (no code
 * or artwork taken from anywhere), drawn with the chosen design system's tokens, so the same « Affiche » follows the
 * brand kit, the house look or an Open Design system. The colours below are DESIGN CONTENT (what the owner's design
 * looks like), not interface colours: the interface itself uses web/src/styles/tokens.css only.
 */
import { newId, type DesignDocData, type DesignNode } from "./designModel.ts";

export type StudioId = "graphic" | "uiux" | "web" | "presentation" | "motion" | "image" | "brand" | "wallpaper";
export interface SystemTokens { bg: string; surface: string; fg: string; accent: string; muted: string; fontDisplay: string; fontBody: string }
export interface Texts { title: string; subtitle: string; body: string; cta: string; brand: string; slide: (n: number) => string }
export interface TemplateDef { id: string; studio: StudioId; key: string; width: number; height: number; build: (k: SystemTokens, tx: Texts) => DesignDocData }
export interface StudioDef { id: StudioId; icon: string; exports: ("png" | "svg" | "pdf" | "html" | "pptx")[]; mascot: string }

/** The studios, in the gallery's order. `icon`: the Higgsfield 3D icon (web/public/xfield/icons). */
export const STUDIOS: StudioDef[] = [
  { id: "graphic", icon: "design", exports: ["png", "svg", "pdf"], mascot: "coral" },
  { id: "uiux", icon: "apps", exports: ["png", "svg", "pdf", "html"], mascot: "sky" },
  { id: "web", icon: "web", exports: ["html", "png", "svg", "pdf"], mascot: "mint" },
  { id: "presentation", icon: "slides", exports: ["pdf", "pptx", "png", "svg"], mascot: "lilac" },
  { id: "motion", icon: "video", exports: ["html", "svg", "png"], mascot: "peach" },
  { id: "image", icon: "image", exports: ["png", "svg", "pdf"], mascot: "rose" },
  { id: "brand", icon: "brand", exports: ["pdf", "png", "svg"], mascot: "violet" },
  { id: "wallpaper", icon: "wallpaper", exports: ["png", "svg"], mascot: "turquoise" },
];

const N = (type: DesignNode["type"], o: Partial<DesignNode>): DesignNode => ({ id: newId(), type, name: o.name ?? type, x: 0, y: 0, w: 100, h: 100, rotation: 0, opacity: 1, fill: "#ffffff", stroke: "transparent", strokeWidth: 0, radius: 0, ...o });
const T = (o: Partial<DesignNode> & { text: string; fontSize: number }, k: SystemTokens, display = false): DesignNode =>
  N("text", { fill: k.fg, fontFamily: display ? k.fontDisplay : k.fontBody, fontWeight: display ? 800 : 400, align: "start", lineHeight: 1.15, h: o.fontSize * 1.4, ...o });
const doc = (width: number, height: number, pages: { name: string; background: string; nodes: DesignNode[] }[]): DesignDocData => ({ v: 1, width, height, pages: pages.map((p) => ({ id: newId("p"), ...p })) });

export const TEMPLATES: TemplateDef[] = [
  { id: "poster", studio: "graphic", key: "poster", width: 1080, height: 1350, build: (k, tx) => doc(1080, 1350, [{ name: "Affiche", background: k.bg, nodes: [
    N("ellipse", { name: "Halo", x: 540, y: -120, w: 700, h: 700, fill: k.accent, opacity: 0.25 }),
    N("rect", { name: "Carte", x: 80, y: 720, w: 920, h: 520, fill: k.surface, radius: 40 }),
    T({ name: "Titre", x: 120, y: 780, w: 840, text: tx.title, fontSize: 96 }, k, true),
    T({ name: "Sous-titre", x: 120, y: 1000, w: 840, text: tx.subtitle, fontSize: 36, fill: k.muted }, k),
    N("rect", { name: "Bouton", x: 120, y: 1110, w: 360, h: 80, fill: k.accent, radius: 40 }),
    T({ name: "Bouton texte", x: 120, y: 1128, w: 360, text: tx.cta, fontSize: 32, align: "middle", fill: k.surface, fontWeight: 700 }, k),
  ] }]) },
  { id: "logo", studio: "graphic", key: "logo", width: 1000, height: 1000, build: (k, tx) => doc(1000, 1000, [{ name: "Logo", background: k.surface, nodes: [
    N("polygon", { name: "Emblème", x: 350, y: 220, w: 300, h: 300, sides: 6, fill: k.accent, fill2: k.fg, gradientAngle: 45 }),
    T({ name: "Nom", x: 100, y: 580, w: 800, text: tx.brand, fontSize: 110, align: "middle" }, k, true),
    T({ name: "Signature", x: 100, y: 740, w: 800, text: tx.subtitle, fontSize: 36, align: "middle", fill: k.muted }, k),
  ] }]) },
  { id: "packaging", studio: "graphic", key: "packaging", width: 1600, height: 1000, build: (k, tx) => doc(1600, 1000, [{ name: "Étiquette", background: k.bg, nodes: [
    N("rect", { name: "Face", x: 500, y: 100, w: 600, h: 800, fill: k.surface, radius: 24, stroke: k.fg, strokeWidth: 3 }),
    N("rect", { name: "Côté gauche", x: 200, y: 100, w: 300, h: 800, fill: k.accent, opacity: 0.85 }),
    N("rect", { name: "Côté droit", x: 1100, y: 100, w: 300, h: 800, fill: k.accent, opacity: 0.85 }),
    T({ name: "Marque", x: 540, y: 200, w: 520, text: tx.brand, fontSize: 72, align: "middle" }, k, true),
    T({ name: "Produit", x: 540, y: 560, w: 520, text: tx.subtitle, fontSize: 40, align: "middle", fill: k.muted }, k),
  ] }]) },
  { id: "mobile", studio: "uiux", key: "mobile", width: 390, height: 844, build: (k, tx) => doc(390, 844, [{ name: "Écran", background: k.bg, nodes: [
    N("rect", { name: "Barre", x: 0, y: 0, w: 390, h: 96, fill: k.surface }),
    T({ name: "Titre écran", x: 24, y: 44, w: 300, text: tx.brand, fontSize: 24, fontWeight: 700 }, k),
    N("rect", { name: "Carte", x: 24, y: 128, w: 342, h: 200, fill: k.surface, radius: 20 }),
    T({ name: "Titre carte", x: 48, y: 152, w: 290, text: tx.title, fontSize: 26 }, k, true),
    T({ name: "Texte", x: 48, y: 230, w: 290, text: tx.body, fontSize: 16, fill: k.muted }, k),
    N("rect", { name: "Bouton", x: 24, y: 740, w: 342, h: 56, fill: k.accent, radius: 28 }),
    T({ name: "Bouton texte", x: 24, y: 754, w: 342, text: tx.cta, fontSize: 18, align: "middle", fill: k.surface, fontWeight: 700 }, k),
  ] }]) },
  { id: "dashboard", studio: "uiux", key: "dashboard", width: 1440, height: 900, build: (k, tx) => doc(1440, 900, [{ name: "Tableau", background: k.bg, nodes: [
    N("rect", { name: "Menu", x: 0, y: 0, w: 260, h: 900, fill: k.surface }),
    T({ name: "Produit", x: 32, y: 36, w: 200, text: tx.brand, fontSize: 24, fontWeight: 700 }, k),
    T({ name: "Titre", x: 300, y: 40, w: 800, text: tx.title, fontSize: 40 }, k, true),
    ...[0, 1, 2, 3].map((i) => N("rect", { name: `Statistique ${i + 1}`, x: 300 + i * 280, y: 130, w: 256, h: 120, fill: k.surface, radius: 20 })),
    N("rect", { name: "Graphique", x: 300, y: 280, w: 1096, h: 560, fill: k.surface, radius: 24 }),
  ] }]) },
  { id: "landing", studio: "web", key: "landing", width: 1440, height: 2000, build: (k, tx) => doc(1440, 2000, [{ name: "Accueil", background: k.bg, nodes: [
    T({ name: "Logo", x: 80, y: 40, w: 300, text: tx.brand, fontSize: 28, fontWeight: 800 }, k),
    T({ name: "Titre", x: 80, y: 260, w: 760, text: tx.title, fontSize: 88 }, k, true),
    T({ name: "Accroche", x: 80, y: 560, w: 640, text: tx.subtitle, fontSize: 28, fill: k.muted }, k),
    N("rect", { name: "Bouton", x: 80, y: 680, w: 300, h: 72, fill: k.accent, radius: 36 }),
    T({ name: "Bouton texte", x: 80, y: 698, w: 300, text: tx.cta, fontSize: 26, align: "middle", fill: k.surface, fontWeight: 700 }, k),
    N("rect", { name: "Visuel", x: 900, y: 200, w: 460, h: 600, fill: k.accent, fill2: k.surface, gradientAngle: 120, radius: 40 }),
    ...[0, 1, 2].map((i) => N("rect", { name: `Atout ${i + 1}`, x: 80 + i * 440, y: 1000, w: 400, h: 360, fill: k.surface, radius: 28 })),
    T({ name: "Texte atouts", x: 120, y: 1060, w: 320, text: tx.body, fontSize: 22, fill: k.muted }, k),
    N("rect", { name: "Pied de page", x: 0, y: 1800, w: 1440, h: 200, fill: k.fg }),
    T({ name: "Mentions", x: 80, y: 1880, w: 800, text: tx.brand, fontSize: 20, fill: k.surface }, k),
  ] }]) },
  { id: "pitch", studio: "presentation", key: "pitch", width: 1920, height: 1080, build: (k, tx) => doc(1920, 1080, [
    { name: tx.slide(1), background: k.fg, nodes: [T({ name: "Titre", x: 160, y: 380, w: 1400, text: tx.title, fontSize: 120, fill: k.surface }, k, true), T({ name: "Sous-titre", x: 160, y: 620, w: 1200, text: tx.subtitle, fontSize: 44, fill: k.accent }, k)] },
    { name: tx.slide(2), background: k.bg, nodes: [T({ name: "Titre", x: 160, y: 140, w: 1600, text: tx.subtitle, fontSize: 72 }, k, true), T({ name: "Texte", x: 160, y: 320, w: 1000, text: tx.body, fontSize: 40, fill: k.muted }, k), N("rect", { name: "Visuel", x: 1260, y: 320, w: 500, h: 560, fill: k.accent, radius: 32 })] },
    { name: tx.slide(3), background: k.accent, nodes: [T({ name: "Conclusion", x: 160, y: 440, w: 1600, text: tx.cta, fontSize: 110, fill: k.surface, align: "middle" }, k, true)] },
  ]) },
  { id: "banner", studio: "motion", key: "banner", width: 1080, height: 1080, build: (k, tx) => doc(1080, 1080, [{ name: "Animation", background: k.bg, nodes: [
    N("ellipse", { name: "Cercle", x: 290, y: 140, w: 500, h: 500, fill: k.accent, opacity: 0.9, anim: "zoom", animDuration: 1.2 }),
    T({ name: "Titre", x: 90, y: 700, w: 900, text: tx.title, fontSize: 84, align: "middle", anim: "rise", animDelay: 0.4 }, k, true),
    T({ name: "Sous-titre", x: 90, y: 860, w: 900, text: tx.subtitle, fontSize: 36, align: "middle", fill: k.muted, anim: "fade", animDelay: 0.9 }, k),
    N("polygon", { name: "Étoile", x: 820, y: 120, w: 140, h: 140, sides: 5, fill: k.fg, anim: "pulse", animDuration: 2 }),
  ] }]) },
  { id: "photo", studio: "image", key: "photo", width: 1080, height: 1080, build: (k, tx) => doc(1080, 1080, [{ name: "Image", background: k.surface, nodes: [
    N("image", { name: "Photo", x: 60, y: 60, w: 960, h: 760, radius: 32 }),
    T({ name: "Légende", x: 60, y: 860, w: 960, text: tx.title, fontSize: 56 }, k, true),
    T({ name: "Crédit", x: 60, y: 970, w: 960, text: tx.subtitle, fontSize: 28, fill: k.muted }, k),
  ] }]) },
  { id: "brandboard", studio: "brand", key: "brandboard", width: 1600, height: 1000, build: (k, tx) => doc(1600, 1000, [{ name: "Planche", background: k.bg, nodes: [
    T({ name: "Marque", x: 80, y: 70, w: 900, text: tx.brand, fontSize: 96 }, k, true),
    T({ name: "Promesse", x: 80, y: 220, w: 900, text: tx.subtitle, fontSize: 34, fill: k.muted }, k),
    ...[k.fg, k.accent, k.surface, k.muted].map((c, i) => N("rect", { name: `Couleur ${i + 1}`, x: 80 + i * 220, y: 380, w: 190, h: 190, fill: c, radius: 24, stroke: k.fg, strokeWidth: c === k.surface ? 2 : 0 })),
    ...[k.fg, k.accent, k.surface, k.muted].map((c, i) => T({ name: `Code ${i + 1}`, x: 80 + i * 220, y: 590, w: 190, text: c.toUpperCase(), fontSize: 22, fill: k.fg }, k)),
    T({ name: "Typo titre", x: 80, y: 720, w: 700, text: `Aa — ${k.fontDisplay.split(",")[0]}`, fontSize: 56 }, k, true),
    T({ name: "Typo texte", x: 80, y: 830, w: 700, text: `Aa — ${k.fontBody.split(",")[0]}`, fontSize: 34, fill: k.muted }, k),
    N("polygon", { name: "Emblème", x: 1100, y: 330, w: 380, h: 380, sides: 6, fill: k.accent, fill2: k.fg, gradientAngle: 45 }),
  ] }]) },
  { id: "desktop", studio: "wallpaper", key: "desktop", width: 2560, height: 1440, build: (k, tx) => doc(2560, 1440, [{ name: "Fond", background: k.bg, nodes: [
    N("rect", { name: "Dégradé", x: 0, y: 0, w: 2560, h: 1440, fill: k.bg, fill2: k.accent, gradientAngle: 35 }),
    N("ellipse", { name: "Lune", x: 1700, y: 220, w: 520, h: 520, fill: k.surface, opacity: 0.55 }),
    N("polygon", { name: "Montagne 1", x: -200, y: 760, w: 1600, h: 1100, sides: 3, fill: k.fg, opacity: 0.35 }),
    N("polygon", { name: "Montagne 2", x: 900, y: 820, w: 1900, h: 1100, sides: 3, fill: k.fg, opacity: 0.55 }),
    T({ name: "Signature", x: 120, y: 120, w: 1200, text: tx.brand, fontSize: 64, fill: k.surface, opacity: 0.8 }, k, true),
  ] }]) },
  { id: "phone", studio: "wallpaper", key: "phone", width: 1170, height: 2532, build: (k) => doc(1170, 2532, [{ name: "Fond", background: k.bg, nodes: [
    N("rect", { name: "Dégradé", x: 0, y: 0, w: 1170, h: 2532, fill: k.accent, fill2: k.bg, gradientAngle: 100 }),
    ...[0, 1, 2, 3, 4].map((i) => N("ellipse", { name: `Bulle ${i + 1}`, x: 100 + ((i * 337) % 900), y: 300 + i * 420, w: 260 - i * 20, h: 260 - i * 20, fill: k.surface, opacity: 0.3 })),
  ] }]) },
];

/** An empty page of a given size (« Partir de zéro »). */
export const blankDoc = (width: number, height: number, background: string): DesignDocData => doc(width, height, [{ name: "Page 1", background, nodes: [] }]);

/** The house look, used when no design system is chosen (the same values as server/src/design-systems.ts SKLUBOT_TOKENS). */
export const HOUSE_TOKENS: SystemTokens = { bg: "#f7f6fc", surface: "#ffffff", fg: "#1b2f5c", accent: "#8f7ae6", muted: "#5d6687", fontDisplay: "Inter, system-ui, sans-serif", fontBody: "Inter, system-ui, sans-serif" };
