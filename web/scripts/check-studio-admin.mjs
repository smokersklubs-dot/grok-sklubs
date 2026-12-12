// From the repository root, run node web/scripts/check-studio-admin.mjs [--all].
// --all adds WebKit and Firefox. SKLUBOT_SHOTS saves screenshots and measurements.
// The Vite fixture is only available to this script. It never uses live accounts.
import { createRequire } from "node:module";
import { join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
const req = createRequire(import.meta.url);
const pw = req("playwright");
const { createServer } = req("vite");
const dir = process.env.SKLUBOT_SHOTS;
if (dir) mkdirSync(dir, { recursive: true });
const server = await createServer({
  root: join(process.cwd(), "web"),
  logLevel: "error",
  server: { host: "127.0.0.1", port: 0 },
  plugins: [
    {
      name: "admin-sample",
      resolveId(id) {
        if (id === "/test-admin.js") return id;
      },
      load(id) {
        if (id === "/test-admin.js")
          return `
 import {createElement} from "react";
 import {createRoot} from "react-dom/client";
 import {AdminSection} from "/src/components/Hosted.tsx";
 const user={name:"Camille Martin",email:"camille@example.test",planId:"test",spentEur:9,budgetEur:12,bots:4,computers:3,awake:2,lastActivity:Date.now(),status:"active"};
 const data={customers:[{...user,id:"one"},{...user,id:"two",email:"association-des-arts-numeriques-et-du-cinema@exemple.test",name:"",spentEur:15}],plans:[{id:"test",nameFr:"Créateur",nameEn:"Creator",kind:'included',priceEur:12,aiBudgetEur:8,position:0,public:true,enabled:true}],settings:{legal:{},creditPacksEur:[5,10],usdToEur:1,trialBudgetEur:1,trialDays:1,graceDays:1,estimates:{}},invites:[],providers:[],owner:true,me:"admin",audit:[{id:"1",at:Date.now(),actorLabel:"Alex",action:"credit.add",targetEmail:"camille@example.test",detail:"Crédit de démonstration"}]};
 window.fetch=async (url,opts)=>new Response(JSON.stringify(String(url).includes("admin/overview")?data:{}),{headers:{"Content-Type":"application/json"}});
 const view=document.createElement("main");
 view.className="app-settings-content settings-pane is-wide";
 document.body.replaceChildren(view);
 document.body.style.overflow="auto";
 createRoot(view).render(createElement(AdminSection,{title:"Administration"}));
 `;
      },
    },
  ],
});
await server.listen();
const errors = [],
  results = [];
function check(ok, label) {
  if (!ok) throw new Error(label);
}
try {
  for (const engine of process.argv.includes("--all")
    ? ["chromium", "webkit", "firefox"]
    : ["chromium"]) {
    const browser = await pw[engine].launch();
    try {
      for (const [w, h] of [
        [320, 568],
        [390, 844],
        [568, 320],
        [667, 375],
        [844, 390],
        [932, 430],
        [768, 1024],
        [1024, 768],
        [1440, 900],
        [1920, 1080],
      ]) {
        const p = await browser.newPage({
          viewport: { width: w, height: h },
          hasTouch: w < 1200,
          ...(engine === "firefox" ? {} : { isMobile: w < 1200 }),
          locale: "fr-FR",
          reducedMotion: "reduce",
        });
        p.setDefaultTimeout(9500);
        p.setDefaultNavigationTimeout(30000);
        p.on("pageerror", (err) =>
          errors.push([engine, w, err.message.slice(0, 120)]),
        );
        const go = async (section) =>
          p.goto(
            server.resolvedUrls.local[0] +
              "?dev=gallery&embed=1&lang=fr&test=1&section=" +
              section +
              "&theme=" +
              (w === 390 || w === 768 ? "dark" : "light"),
          );
        const shot = async (label) => {
          await p.evaluate(() => document.fonts.ready);
          if (dir && (engine === "chromium" || w === 844))
            await p.screenshot({
              path: join(
                dir,
                (engine === "chromium" ? "" : engine + "-") +
                  label +
                  "-" +
                  w +
                  ".png",
              ),
            });
        };
        try {
          await go("studio");
          await p.locator(".studio-timeline-content").first().waitFor();
          await p.locator(".studio-stage-wait").waitFor({ state: "hidden" });
          await p
            .locator(
              h < 600 || w < 720 ? ".studio-phone-bar" : ".studio-inspector",
            )
            .waitFor();
          // Allow resize observers and the media aspect ratio to settle after loading.
          await p.evaluate(() => document.fonts.ready);
          await p.waitForFunction(() => {
            const stage = document
              .querySelector(".studio-stage")
              ?.getBoundingClientRect();
            const area = document
              .querySelector(".studio-stage-area")
              ?.getBoundingClientRect();
            return (
              area &&
              stage &&
              stage.height > 0 &&
              stage.height <= area.height + 1
            );
          });
          await shot("studio");
          if (w === 390 || w === 844) {
            const room = p.locator(".studio-room");
            const more = p.locator(".studio-topbar .studio-menu-button").last();
            await more.click();
            await p
              .getByRole("menuitem", { name: "Agrandir le Studio" })
              .click();
            await p.locator(".studio-room.is-max").waitFor();
            check(
              await room.evaluate(
                (el) =>
                  getComputedStyle(el).position === "fixed" &&
                  el.getBoundingClientRect().height >= innerHeight - 1,
              ),
              "Maximize failed",
            );
            await more.click();
            await p
              .getByRole("menuitem", { name: "Réduire le Studio" })
              .click();
            await p.locator(".studio-room:not(.is-max)").waitFor();
          }
          results.push([
            engine,
            w,
            "studio",
            await p.evaluate(() =>
              [
                ".studio-room",
                ".studio-stage",
                ".studio-timeline",
                ".studio-phone-bar",
                ".studio-inspector",
              ].map((s) => {
                const el = document.querySelector(s);
                if (!el) return null;
                const r = el.getBoundingClientRect();
                return [
                  Math.round(r.width),
                  Math.round(r.height),
                  Math.round(r.bottom),
                ];
              }),
            ),
          ]);
          for (const [width, height, bottom] of results
            .at(-1)[3]
            .filter(Boolean)) {
            check(
              width > 0 && height > 0 && bottom <= h + 1 && width <= w + 1,
              "Studio element outside viewport " + [width, height, bottom],
            );
          }
          if (await p.locator(".studio-phone-actions").count()) {
            await p
              .locator('.studio-phone-actions [data-action="media"]')
              .click();
            await p.locator(".studio-sheet").waitFor();
            await shot("sheet");
            const panel = p.locator(".studio-sheet");
            check(
              await panel.evaluate(
                (el) =>
                  el.clientWidth >= 220 &&
                  el.scrollWidth <= el.clientWidth + 1 &&
                  el.clientHeight >= 120,
              ),
              "media panel cropped",
            );
            if (w === 390) {
              await p.setViewportSize({ width: 844, height: 390 });
              await p
                .locator(".studio-room.is-landscape .studio-sheet")
                .waitFor();
              check(
                await p
                  .locator(".studio-sheet")
                  .evaluate((el) => el.getBoundingClientRect().left > 300),
                "sheet hides preview",
              );
              await p.setViewportSize({ width: w, height: h });
              await p
                .locator(".studio-room:not(.is-landscape) .studio-sheet")
                .waitFor();
            }
            await p.locator(".studio-sheet-close").click();
            await panel.waitFor({ state: "hidden" });
          } else {
            await p.locator("#studio-tab-film").focus();
            await p.keyboard.press("Enter");
            await p.locator('#studio-tab-film[aria-selected="true"]').waitFor();
            await p.locator("#studio-tab-shot").focus();
            await p.keyboard.press("Enter");
            await p.locator('#studio-tab-shot[aria-selected="true"]').waitFor();
            if (w === 768) {
              await p.setViewportSize({ width: 390, height: 844 });
              await p.locator(".studio-phone-bar").waitFor();
              await p.setViewportSize({ width: w, height: h });
              await p.locator(".studio-inspector").waitFor();
            }
          }
          await go("basics");
          await p.waitForSelector(
            ".gallery, .gallery-app, .gallery-section, #root > *",
          );
          await p.evaluate(() => import("/test-admin.js"));
          await p.locator(".hosted-who").first().waitFor();
          await shot("clients");
          const measure = async (label) =>
            results.push([
              engine,
              w,
              label,
              await p.evaluate(() =>
                Array.from(
                  document.querySelectorAll(
                    ".table-wrap, .settings-pane,.hosted-manage",
                  ),
                ).map((el) => el.scrollWidth - el.clientWidth),
              ),
            ]);
          await measure("clients");
          const manage = p.locator(".hosted-table button").first();
          check(
            await manage.evaluate(
              (el) => el.getBoundingClientRect().right <= innerWidth,
            ),
            "Manage button clipped",
          );
          check(
            await p
              .locator(".hosted-who")
              .last()
              .evaluate((el) => el.textContent.split("@").length === 2),
            "Duplicate email",
          );
          await p.locator(".hosted-table button").first().click();
          await p.locator(".hosted-manage").waitFor();
          await measure("manage");
          await shot("manage");
          for (const [idx, sel] of [
            [1, ".hosted-offer"],
            [2, ".hosted-card"],
            [3, "[role=tabpanel]"],
            [4, ".hosted-settings"],
          ]) {
            await p.locator(".hosted-tabs button").nth(idx).click();
            await p.locator(sel).first().waitFor({ state: "attached" });
            if (idx === 1)
              await p.locator(".hosted-offer summary").first().click();
            await measure("tab-" + idx);
          }
          await p.locator(".hosted-tabs button").last().click();
          await p.locator(".hosted-audit").waitFor();
          await measure("audit");
          await p.locator(".hosted-tabs button").last().focus();
          await p.keyboard.press("Home");
          await p.locator(".hosted-who").first().waitFor();
          for (const [, , label, sizes] of results.filter(
            (x) => x[0] === engine && x[1] === w && x[2] !== "studio",
          )) {
            check(
              sizes.every((n) => n < 2),
              label + " overflow " + sizes,
            );
          }
        } catch (e) {
          errors.push([engine, w, e.message.slice(0, 160)]);
          if (dir)
            await p
              .screenshot({
                path: join(dir, "failed-" + engine + "-" + w + ".png"),
              })
              .catch(() => {});
        } finally {
          await p.close();
          console.log(engine, w, errors.length);
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
console.log(results.length, "measurements", JSON.stringify(errors));
if (dir)
  writeFileSync(join(dir, "sizes.json"), JSON.stringify({ results, errors }));
if (errors.length) process.exitCode = 1;
