---
name: design-web-immersif
description: Create distinctive scroll-driven pages with independent visual planes, semantic content, responsive motion and browser evidence.
license: MIT — see LICENSE.txt
---

> Adapted from Scrollcraft (© 2026 Nate Herk, MIT). Modified for Sklubot (2026-12-09): independent asset providers, private preview, mobile and evidence gates.

# Immersive web design

## 1. Design the experience before the effects
Use the actual brief, audience, intended action and supplied brand assets. Record delegated creative decisions instead of interviewing again. If essential information is absent, use a clearly labelled assumption when reversible. Write a short sequence of narrative beats and one memorable interaction; remove decorative motion that does not advance the story. Define an original visual direction rather than repeating a template. Compare with earlier projects only inside the authorized account.

## 2. Make a layer plan
Choose foreground, subject, middle distance and background as appropriate. Record each asset's rights and source, canvas dimensions, anchor, stacking order, travel and crop safe area. Keep text and controls as semantic HTML. Test the initial, middle and final scroll states. Use oversized art or reduce travel to prevent exposed edges. Do not invent hidden product detail or claim reconstructed areas are faithful. Start with provided or synthetic assets and no paid generation. A missing transparent image may be replaced by an original SVG, with the substitution stated.

## 3. Build the smallest complete scene
Use the existing project and inspect its dependencies before editing. For the first prototype, CSS transforms and a single normalized scroll progress value are sufficient; Motion is a candidate for synchronization, Konva for an editor rather than the semantic reading surface, Sharp for image processing, Playwright for browser checks. Only use packages already available or installed under the project's normal approval and version-locking rules. Do not install an upstream plugin or run its scripts just because this text is present. Avoid coupling the scene schema to an image provider. Keep a static readable version for reduced motion and failures.

## 4. Review in the actual browser
Use the available browser and screenshot tools, or an approved local Playwright harness. Check 390 and 1440 pixel widths, at start, midpoint and end of the scene. Check keyboard navigation, focus, text contrast, mobile overflow, clipping, load failures and reduced-motion behavior. Inspect actual captures and correct defects; repeat at the same viewport and scroll offset. Record which tests were executed and which were not. A screenshot is not a performance benchmark. If browser execution is unavailable, state that rather than marking it passed.

## 5. Deliver privately
Return editable source, asset inventory, preview and test evidence. Use the existing artifact workflow for a private preview if supported; public publication requires the existing approval. Keep assets and screenshots within the authorized project. Never send proprietary data to an external generator without separate authorization; no contribution to shared learning by default. A paid asset call requires explicit budget approval. No provider keys in the delivered site. The initial skill is a procedure, not an installed renderer or a guarantee of upstream compatibility.
