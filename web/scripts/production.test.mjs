// The « Production » group (web/src/lib/production.ts, docs/experience/XFIELD-PAGES.md): every studio opens its real
// module — a destination of the app or the video studio's window —, a studio without one says « à venir », and the
// sidebar and the phone's « Plus » sheet both list them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STUDIOS, STUDIO_READY, STUDIO_TARGET, STUDIO_ICON3D, studioOfDestination } from "../src/lib/production.ts";
import { DESTINATIONS, PRODUCTION, DEFAULT_VIEW, SLUG } from "../src/lib/destinations.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("six studios, in the owner's order, each with a real target", () => {
  assert.deepEqual([...STUDIOS], ["workflows", "social", "design", "video", "game3d", "developer"]);
  for (const s of STUDIOS) {
    const t = STUDIO_TARGET[s];
    if (t.kind === "dest") assert.ok(DESTINATIONS.includes(t.dest) && PRODUCTION.includes(t.dest), s);
    else assert.equal(t.kind, "videoStudio", s);
  }
  assert.equal(STUDIO_TARGET.video.kind, "videoStudio", "Vidéo & Motion opens the existing VideoStudio window");
  assert.equal(SLUG[DEFAULT_VIEW.workflows], "workflows");
  assert.equal(SLUG[DEFAULT_VIEW.social], "social");
  assert.equal(SLUG[DEFAULT_VIEW.design], "design");
});

test("every studio of the Production destinations is reachable, and back", () => {
  for (const d of PRODUCTION) assert.ok(studioOfDestination(d), d);
  assert.equal(studioOfDestination("home"), null);
});

test("each studio has its Higgsfield 3D icon in web/public/xfield/icons", () => {
  for (const s of STUDIOS) {
    for (const px of [96, 192]) assert.ok(readFileSync(new URL(`../public/xfield/icons/${STUDIO_ICON3D[s]}-${px}.webp`, import.meta.url)).length > 0, `${s} ${px}`);
  }
});

test("a studio without its own module says « à venir » and opens a page that links to what exists", () => {
  const notReady = STUDIOS.filter((s) => !STUDIO_READY[s]);
  assert.ok(notReady.includes("game3d") && notReady.includes("developer"));
  const hub = read("../src/components/StudioHub.tsx");
  for (const s of notReady) assert.match(hub, new RegExp(`\\b${s}: \\[`), `${s}: what exists and what comes`);
  assert.match(hub, /openDestination\("creations"\)/);
  const app = read("../src/App.tsx");
  assert.match(app, /case "workflows": return <Suspense fallback=\{null\}><WorkflowStudio \/><\/Suspense>/, "the real Workflow Studio");
  assert.match(app, /case "social": return <Suspense fallback=\{null\}><SocialStudio \/><\/Suspense>/, "the real Social Studio");
  assert.match(app, /case "design": return <div className="main dest-page ds-main"><Suspense fallback=\{null\}><DesignStudio \/><\/Suspense><\/div>/, "the real Design Studio");
  const nav = read("../src/components/ProductionNav.tsx");
  assert.match(nav, /openModal\(\{ kind: "videoStudio" \}\)/);
  assert.match(nav, /aria-current=\{current === s \? "page" : undefined\}/);
  assert.match(read("../src/components/DestinationNav.tsx"), /<ProductionTiles onPick=\{onClose\} \/>/, "the phone's « Plus » lists the studios");
});
