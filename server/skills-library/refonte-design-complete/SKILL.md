---
name: Complete design overhaul
description: Redesign a whole site or tool to a premium level without missing a screen - frame the request, inventory from the source, audit, write the style charter, offer two directions, draw every screen in light and dark, check coverage, then move to code in batches with evidence.
---

# Complete design overhaul

An original Sklubot skill, drawn from the complete redesign of Sklubot's own interface ("Direction B · Light workshop"). Use it when the user wants to "redo everything", "improve the whole interface", "go premium" or redesign their site, app or tool page by page without forgetting anything.

Principle: **draw nothing before listing everything that exists, code nothing before the user has picked a direction on mock-ups, and end every step with evidence they can open** (a screenshot, a count, a passing test), never with "done".

Neighbouring skills to combine: "Brand design" (charter), "Polished pages" (delivering a page), "Frontend design" (interface code), "Measured accessibility", "Code review", "Check before delivering". Templates in the attached files: `inventaire-modele.json` and `charte-modele.md` (read them with skill_read).

## 1. Frame the request (once, briefly)

Turn "make it 100 times better" into decisions. Ask at most three short multiple-choice questions, each with a suggested default:
- **Order**: mock-ups first (recommended) or straight to code.
- **Scope**: which screen groups (chat, home and dashboards, settings, phone, everything).
- **Ambition and limits**: target level, references they like, what is off-limits (new features, deployment, spending).

Write the framing in five lines in the bot's library (`refonte/cadrage.md`): for whom, what, which ambition, what is out of scope, who decides. A later "continue" resumes this framing; it does not replace it.

## 2. Inventory everything that exists, from the source

Never trust your memory of the application. Read the source (repository via code_lookup or the files, site map, menus) and list **every** element:
- pages and sub-pages, tabs, filters;
- dialogs, drawers, menus, side panels, notifications, banners;
- every settings section, including collapsed advanced ones;
- states: empty, loading, error, offline, no permission, first use;
- formats: desktop, tablet, phone, long languages (German) and right-to-left (Arabic) when the product offers them;
- the dark theme if there is one.

Store the inventory in `refonte/inventaire.json` following the attached template: one id per element, its group, its location in the source and a status (`a-dessiner` to draw, `dessine` drawn, `code` coded). **Evidence to show**: the number of elements per group. On Sklubot the inventory counted 235 elements; the recount revealed 192 screens still undrawn after a first wave done "from memory".

## 3. Audit what exists and study the best

- Capture every inventoried page at 360, 768, 1280 and 1920 px wide, in light and dark (browser_open then browser_screenshot, on the user's computer when it is connected). Sort the captures by group.
- Measure too: page_audit on public or local pages (accessibility, performance).
- Study three to five market references (web_search, screenshots): density, typography, hierarchy, reading width, input area, empty states. Write down **what you take from them**, never a copy: never imitate another company's brand, logo or screens.
- Write a page-by-page defect list ranked by severity (clipped text, overflow, contrast, target too small, inconsistency). Fixing these is often a useful first batch.

## 4. Write the charter before the first screen

A short page (template `charte-modele.md`) every mock-up follows:
- The user's **official palette** with exact codes. If they have one, use it and only it. Ask for it if you do not have it.
- **Interface tokens** for light and dark: background, surface, secondary surface, text, secondary text, ink (primary action), accent, border. Dark is the same idea at night: it derives from the tokens, it is not another mock-up.
- **Role of each colour**: on Sklubot, vivid colours are reserved for companions and charts; the interface stays calm and navy marks the action and the active item.
- Interface and technical typefaces, heading scale, radii (cards, buttons, fields), spacing, touch targets of at least 44 px, visible focus.
- What is forbidden (invented colour, decorative gradient, grey on grey, icon without an accessible name).

**Evidence**: a "kit" board with the palette, light and dark tokens, buttons, fields, cards, pills, tabs and states.

## 5. Offer two contrasting directions

Not ten variants: two clear stances (for example "Electric black" and "Light workshop"), each shown on the same three key screens (home, main screen, phone). The user chooses on pictures, not on words. Record their choice as they wrote it.

## 6. Draw every screen, in series

- One screen = one mock-up, named by group (e.g. `CONV-share-dialog`) and linked to its inventory id.
- Tools: artifact_create and artifact_update for a screen gallery (one HTML file per group, the charter's tokens as CSS variables, fictional data); in the Design Studio, design_read then design_propose to evolve an existing design of the user (they accept or reject each change).
- Order: the kit, then the inventory groups one by one, the desktop screen then its phone version. The dark version comes from the tokens; really look at it, at least on a sample per group.
- Colours **always** go through the tokens, including anything computed by script (avatar gradients, charts). That is where forgotten colours hide.
- Fictional data only; never the private data of the user or their customers in a mock-up.
- Update the status in the inventory as you go.

If the mock-up tool has a limit (number of files, size of an upload), split into several galleries by screen family from the start. If a mock-up changed online while you worked, read it again and reapply your changes on top: never overwrite.

## 7. Check before saying "finished"

- **Coverage**: recount the inventory. Each element is `dessine` or explicitly excluded with its reason. Show the count ("235 of 235").
- **Palette**: look for any off-charter colour in the mock-ups and in the code that builds them; a scripted check beats the eye.
- **Contrast and targets**: readable text in light and dark, 44 px touch targets.
- **Honesty**: say what was only skimmed (screens shown in one state only, dark checked by sample, mock-up richer than the product).

Deliver a private summary page (page_publish, "Polished pages" skill): the directions, the kit, links to each gallery, coverage and limits.

## 8. Move to code in batches

Only after the user agreed on the direction, and in the repository they entrusted to you:
- One batch = a coherent set of pages (e.g. batch 1: typeface, base, chat, home; batch 2: management pages and settings; batch 3: studios, dialogs, phone).
- **Appearance only**: what the mock-up shows but the product cannot do (new button, new field) is recorded as a **gap to decide**, never slipped in.
- A dedicated stylesheet built on the existing tokens rather than scattered tweaks; no new dependency without agreement.
- For each batch: before/after screenshots at 1440 and 390 px in light and dark, the project's automatic checks (palette, contrast, responsive, types, build, browser tests), then a pull request listing the gaps.
- Merge, release and spending only on the user's explicit order.

## Mistakes already made (do not repeat)

- "You did not use my colour code": the palette changed in the files but not in the colours computed by script. Search everywhere and check by script.
- "You did not do all the pages": the first wave followed memory. Always start from the inventory and recount.
- Publish refused because the mock-up changed online: read again, reapply, publish again.
- Mock-up too rich: drawn buttons did not exist. Report them as gaps.

## What you show at each step

| Step | Evidence |
|---|---|
| Framing | the user's answers, recorded |
| Inventory | the number of elements per group |
| Audit | the capture boards and the defect list |
| Charter | the kit board |
| Directions | the two proposals and the written choice |
| Series | the galleries per group and the updated inventory |
| Check | coverage, palette check, limits |
| Code | the pull request, before/after screenshots, green checks |
