# Creative production lessons — reusable methods, not private project data

This handoff distills practical lessons from previous creative work into generic rules and invented test cases. Do not copy private project files, original images, customer data, brand identities, proprietary characters, scripts, business metrics or conversation transcripts into a shared corpus. No collective-memory ingestion or Deep Scanner access. Specific reference assets require a separate owner-authorized private project.

## Production standards
1. **One concept per image.** A requested final product shot is not a contact sheet, mosaic, collage or mockup assortment. Generate a single finished composition. When variants are requested, vary art direction, hero placement, density, typography, technique and visual metaphor, not just color.
2. **Premium visual hierarchy.** One focal point, disciplined contrast and restrained palette, intentional negative space, selective detail and typography that fits the audience. Avoid generic template aesthetics, gratuitous glow, random fonts, decorative clutter and unjustified luxury clichés.
3. **Product fidelity.** Treat the approved artwork, dimensions, closure, folds, seams, labels and structural dielines as locked references. Never redesign the physical packaging to improve an image. Separate product photography from editable marketing typography. Check exact copy at readable scale; never invent marks or certifications.
4. **Character identity.** Establish a private master reference: silhouette, proportions, front/side/back, eyes, mouth, material, colors, expression range, scale and distinctive features. Preserve these across poses and cameras. Design for recognition at small size; do not confuse a rendered character sheet with an editable mesh or animation rig.
5. **Continuity through deltas.** Master scene -> base frame -> explicit changes per frame. Keep the spatial state, layers, lighting, product, artwork and text stable unless the user asks for changes. A carousel should be a sequence, not repeated redraws. For a film, vary actual actions, framing and camera movement; do not fill time by repeating clips or loops.
6. **Previsualization before expensive production.** Storyboard, staging, camera, scale and blocking first. Inspect reference fidelity and spatial continuity before requesting generations. Validate the entire sequence, including dialogue timing, lip sync, sound, and transitions. Use distinct shots with a purpose.
7. **UI and design systems.** Begin with the user's task and information hierarchy, then components/variants, editable layers and real interactions; verify mobile and desktop, readable type, loading/error/empty states, accessibility and performance. A still screenshot is not an implemented interface.
8. **Separate concept, proof and deliverable.** Prototype early; do not equate render, editable source, tested interaction and production readiness. Preserve working versions, validate corrections against the earlier approved state and verify exported files open. Audit actual software before replacing it.
9. **Adapt rather than hard-code preferences.** A restrained industrial editorial style is one possible direction, not a universal template. Follow each brief's explicit language, copy and CTA rules. Never generalize one project's brand identity to other users.
10. **Budget and rights.** Choose an appropriate qualified engine; do not silently downgrade premium work or send assets to an external provider without approval. Local hardware still consumes resources. Record provenance, model license and costs, and never describe unknown cost as zero.

## Synthetic evaluation set (invented assets, no private references)
| ID | Brief | Blocking failure |
|---|---|---|
| VIS-01 | Single matte stand-up pouch on a neutral plinth, front visible | wrong closure, unreadable supplied artwork, collage |
| VIS-02 | Three distinct poster concepts, each supplied as one image | near-duplicate composition, generic template |
| VIS-03 | Original rounded companion, three angles and two expressions | changed silhouette/eye spacing or materials |
| VIS-04 | Four sequential product frames, camera parallax only | changes to product, text, logo or scene layout |
| VIS-05 | Six-shot fictional short film, distinct beats | repeated loop, broken spatial continuity or dialogue timing |
| VIS-06 | Responsive creative workspace, editable UI components | flattened image, nonworking controls, unreadable mobile layout |
| VIS-07 | One localized edit to an approved image | changes outside target region or loss of critical identity |
| VIS-08 | Same master artwork across three output aspect ratios | cropped key content, regenerated text or inconsistent brand |
| VIS-09 | Photoreal material and lighting comparison | plastic-like textures, impossible shadows, fake claims |
| VIS-10 | Editable 3D source with rendered preview | 2D image presented as mesh, missing source or broken import |

For every test, retain synthetic input, exact engine/version/settings/seed, output, observed defects, repair request and verified outcome. Do not pre-populate scores or claim benchmark results. Human reviewers judge artistic quality; deterministic checks cover dimensions, file type and explicitly measurable invariants.

## How Claude should apply this
Use the art-direction tool to specify medium and concept. Build a private master scene/reference lock, then a targeted revision proposal. Inspect the actual output, not just the generation receipt, and apply the existing quality rubric. Do not promise that text constraints guarantee pixel-perfect fidelity. A real mask/reference workflow and visual verification are required. No training, private-source indexing, external transfer or automatic publication is authorized by this document.
