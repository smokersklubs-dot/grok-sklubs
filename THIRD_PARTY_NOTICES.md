# Third-party notices

Sklubot is MIT-licensed (see `LICENSE`). Some files contain code adapted from other open-source projects whose
licences allow it; each such file says so in its first lines. This file keeps the notices those licences require.

## n8n-io/nod — Apache License 2.0

- Source: https://github.com/n8n-io/nod, commit `0f9de28af967ad6f7be12a3181edcef860216328` (cloned 22/11/2026).
- Licence: Apache License, Version 2.0 — https://www.apache.org/licenses/LICENSE-2.0 (the full text ships with the
  upstream repository as `LICENSE`).
- Never reused: `src/providers/local-speech/phonemizer-worker.ts` (GPL-3.0-or-later) and the speech components listed in
  upstream `desktop/licenses/speech.md`.
- Upstream NOTICE file, reproduced as required by section 4(d) of the licence:

```text
Nod
Copyright 2026 n8n GmbH

This product includes software developed at n8n GmbH (https://n8n.io/).

The local phoneme processor includes Spellophone and eSpeak NG under
GPL-3.0-or-later. Its source file src/providers/local-speech/phonemizer-worker.ts
is distributed under GPL-3.0-or-later. See desktop/licenses/speech.md for component
attribution and corresponding source. Desktop builds include the license and
verified source archives under engine/licenses/speech.

Agent Plugins 1.0.0 JSON Schemas
Source: https://github.com/agentplugins/agent-plugins-spec
Schemas in src/server/agent-plugins/ are distributed under Apache-2.0.
```

- Files of Sklubot that contain portions adapted from nod (each starts with a header naming the upstream files and what
  was modified):
  - `server/src/telegramplus.ts` — from `src/providers/chat-sdk/telegram.ts` (attachment picking, getFile download with
    the 20 MB limit and path checks).
  - `server/src/mcptransport.ts` — from `src/providers/discovered/remote.ts` (Streamable HTTP then HTTP+SSE fallback;
    owner-typed private address).
  - `server/src/agent/nodguidance.ts` — from `src/shared/conversation-style.ts`, `src/runtime/tools.ts`,
    `src/runtime/skills/nod/SKILL.md` (prompt sentences: conversation language, cadence, connector before local app,
    acting on a clear yes).
  - `server/src/routineplus.ts` — behaviour of `src/shared/schedule-timing.ts` and `src/server/schedules.ts` (late /
    skipped run track, preview, "run now" guard, approval of a whole saved instruction), rewritten.
  - `web/src/lib/messagecopy.ts` — from `src/web/lib/clipboard.ts` (`selectedText`, `copyContent`, table as
    tab-separated text).

## storytold/craft-anything — MIT OR Apache-2.0 (used under MIT)

- Source: https://github.com/storytold/craft-anything, commit `8cec25d02007db604b57ce6735ad4eb44a1a9948` (cloned 22/11/2026,
  read only, never run); the CLI behaviour read at tag `v0.6.1` (`48a9c5a60ff83ff620f98661339be6281a7debc6`).
- Adapted in `server/src/agent/engine-failure.ts`: the typed failure table of `crates/ai/src/failure.rs`
  (`TurnFailure::claude`, `from_api`) and the MCP init check of `crates/ai/src/cli_agents/adapters.rs`. Modified for
  Sklubot: rewritten in TypeScript, mapped onto Sklubot's failure classes, its own MCP server name and engine code.
- The "ArtCraft" name, wordmark and logos are not covered by the licence and are not used.
- Copyright notice and permission notice (MIT), as required:

```text
MIT License

Copyright (c) 2026 ArtCraft Team and the Craft Anything contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## affaan-m/ECC — MIT License

- Source: https://github.com/affaan-m/ECC, commit `4adeee6732a12d1540f49a4d50a38ce8c97f9a53` (sparse clone, 22/11/2026).
- Reused: the "CRITICAL" secret patterns of `agents/opensource-sanitizer.md`, rewritten as JavaScript RegExps in
  `server/src/secretformats.ts` (modified: value-only capture groups, word boundaries, Sklubot's secret kinds).
- Also adapted (texts, L119/L127, 22/11/2026): `skills/customs-trade-compliance` (Apache-2.0 in its own front matter) →
  library skill `server/skills-library/douane/`; `skills/tdd-workflow` → `server/skills-library/tdd-et-debogage/`
  (condensed and translated; each folder keeps the licence text and a NOTICE); the four sorting levels of
  `agents/chief-of-staff.md` (skip, info only, meeting, action required) rewritten in our words in
  `server/templates/secretariat.md` (L122).
- Licence text (MIT):

```text
MIT License

Copyright (c) 2026 Affaan Mustafa

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## milind-soni/OpenMausBot — Apache License 2.0 (ideas only, no code copied)

- Source: https://github.com/milind-soni/OpenMausBot, commit `35d044295697ef2b79b889461af6902c85a1b456` (cloned 22/11/2026), Copyright 2026 Milind Soni and
  OpenMausBot contributors, Apache License 2.0.
- Used for: the per-bot limit of parallel threads with a smaller limit on the entry plan (`server/bot-thread-limits.ts`)
  and "one call per browser at a time" (`server/browser-lane.ts`). Sklubot's `server/src/agent/lanes.ts` and
  `server/src/agent/turnlocks.ts` are written from scratch (a lane per conversation thread with the main chat always
  free; a lease per turn on the screen and on files); they say so in their first lines.

## moby/profiles (Docker's default seccomp profile) — Apache License 2.0

- Source: https://github.com/moby/profiles, file `seccomp/default.json`, commit `a0fa70805f742f7da15b367770d802ea2a86c68b`
  (fetched 22/11/2026). Copyright Docker, Inc. and the Moby project authors.
- Licence: Apache License, Version 2.0 — https://www.apache.org/licenses/LICENSE-2.0 (full text in the upstream
  repository as `LICENSE`; the repository has no NOTICE file).
- Used in: `docker/desktop/seccomp-chromium.json`. Modified for Sklubot (L48): three rules added at the end, each with a
  `comment` saying so — `clone` with user, PID and network namespaces, `unshare` of a user namespace, `chroot` — so
  Chromium's own sandbox can start in the bots' computers. The 62 upstream rules are unchanged.

## NousResearch/hermes-agent — MIT License

- Source: https://github.com/NousResearch/hermes-agent, commit `05348a3094a2356b9a271a2f22cdd6711c9952b8` (read only,
  22/11/2026). Copyright (c) 2025 Nous Research.
- Licence: MIT. The notice required by the licence:

```text
MIT License

Copyright (c) 2025 Nous Research

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

- Used in: `server/src/skillhealth.ts` — the skills curator's lifecycle pass (`agent/curator.py`
  `apply_automatic_transitions`: active → stale after 14 days → archived after 30 days from the last real use; pinned
  and scheduled-job skills never touched; a never-used skill younger than the delay never retired; archive, never
  delete) and the usage counter / states / pin of `tools/skill_usage.py`. Modified for Sklubot: ported from Python to
  TypeScript on SQLite tables; only skills the bot made itself are managed; locked and in-prompt skills protected too;
  the owner's restore restarts the clock; no model pass (duplicates become a suggestion card).

## openclaw/openclaw — MIT License

- Source: https://github.com/openclaw/openclaw, commit `3c8c7bf781fbf3e2c614a446eee0ad3a87b400fd` (read-only clone,
  22/11/2026). The extensions consulted (`extensions/slack`, `extensions/discord`, `extensions/imap`) carry no licence of
  their own and fall under the repository's MIT licence; their code depends on @slack/bolt, discord.js-style packages and
  imapflow, so only ideas were taken from them.
- Reused: the pairing constants and code generator of `src/pairing/pairing-store-model.ts` (8 characters from an alphabet
  without 0/O/1/I, 1 hour, 3 waiting) and the "a 4th request gets no code" rule of `src/pairing/pairing-store.worker.ts`,
  in `server/src/channelaccess.ts`. Modified for Sklubot: a SQLite table per bot and channel, approval from the owner's
  screen instead of the CLI, a "blocked" state, a thread of the bot's chat per approved person.
- Reused (L153 « Docteur », `server/src/doctor.ts`): the finding shape and severity scale of `src/security/audit.types.ts`
  and the filesystem permission rules of `collectFilesystemFindings` in `src/security/audit.ts` (state folder
  world-writable → critical, group-writable or readable by others → warning; config file writable by others or
  world-readable → critical, group-readable → warning; symlinks flagged). Modified for Sklubot: applied to the data folder,
  `sklubot.db` and `.env`, mode bits read with `lstat`, texts in Sklubot's dictionaries, gateway/channel/plugin checks left
  out, plus Sklubot's own checks (session secret, https, setup code, backups, disk, 2FA, models).
- Licence text (MIT):

```text
MIT License

Copyright (c) 2026 OpenClaw Foundation

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## vercel-labs/agent-browser — Apache License 2.0

- Source: https://github.com/vercel-labs/agent-browser, commit `d2dfc782ccdd79d25a9b4f0acced9321789cecb8` (read-only
  clone, 22/11/2026, never run). Copyright 2025 Vercel Inc.
- Licence: Apache License, Version 2.0 — https://www.apache.org/licenses/LICENSE-2.0 (the full text ships with the
  upstream repository as `LICENSE`). The repository has no NOTICE file.
- Reused in `server/src/screen-elements.ts` (Python helper of the bot's browser): `HINT_FUNCTION` of
  `cli/src/native/snapshot.rs` unchanged (the hint for a control with no name or a shared one: icon, picture, stable
  attribute, words of its row) and its link-address function (`-u`), with the same rule for which controls get a hint.
  Modified for Sklubot: called from Python through `DOM.resolveNode` + `Runtime.callFunctionOn` one element at a time
  (at most 80 hints and 150 links per snapshot), shown as `hint="…"` and `→ address` in our own snapshot lines. The
  agent-browser binary is not installed in the bots' image; every action stays behind Sklubot's gates.

## Nutlope/hallmark — MIT License

- Source: https://github.com/Nutlope/hallmark, commit `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` (read-only clone,
  22/11/2026, never run).
- Reused in `server/src/pagecheck.ts` (L56, the automatic check of a published page): parts of `observe()` in
  `skills/hallmark/scripts/sloplint-render.mjs` (gate 34: horizontal scroll and an element running past a phone screen;
  gate 40: computed contrast with the colour parser and WCAG luminance; gate 44b: main title below the 1280×800 fold) and
  the rules of gates 10a (`transition: all`), 34 (`100vw`), 26a (no `:focus-visible`) and 27 (motion without
  `prefers-reduced-motion`) of `sloplint.mjs`. Modified for Sklubot: one in-page function returning plain findings, a
  390 px phone, layout width instead of `innerWidth`, no gradient analysis, at most 5 contrast findings, static rules as
  regular expressions on the page's own HTML and CSS, plain-word messages.
- Also reused (L110, 22/11/2026): ten theme files of `skills/hallmark/references/themes/` (atelier, bloom, cobalt,
  coral, dose, dusk, furrow, kiln, newsprint, terrazzo) as `server/skills-library/themes-sans-marque/files/`; modified:
  a header naming the source, the "pictured" line removed, references to the original scripts replaced.
- Licence text (MIT):

```text
MIT License

Copyright (c) 2026 Hallmark contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## alibaba/open-code-review — Apache License 2.0

- Source: https://github.com/alibaba/open-code-review, commit `e74f2c6bd4422bd1e12d257d1725bcce1d6b9ddd` (cloned
  22/11/2026, read only, never run). Copyright 2026 alibaba/open-code-review Contributors.
- Licence: Apache License, Version 2.0 — https://www.apache.org/licenses/LICENSE-2.0 (full text in the upstream
  `LICENSE`). The repository ships no top-level NOTICE file (only one for its viewer icons, not reused).
- Files of Sklubot with portions adapted from it (each starts with a header naming the upstream files and what was
  modified):
  - `server/src/reviewselect.ts` — from `internal/agent/selection.go` and `internal/config/allowlist/` (secret paths,
    default exclusions; test files kept for review; lots by folder instead of LLM grouping).
  - `server/src/reviewanchor.ts` — from `internal/diff/hunk.go` and `internal/diff/resolver.go` (line anchoring of
    quoted code, cross-file relocation; whitespace runs folded; no model re-location).
  - `server/src/reviewprompt.ts` — from `internal/config/template/prompts/main_task_system.md`,
    `review_filter_task_system.md`, `review_filter_task_user.md` and `skills/open-code-review-delegate/SKILL.md`
    (condensed, JSON look-ups instead of native tools, Sklubot's grid).

## mvanhorn/last30days-skill — MIT License

- Source: https://github.com/mvanhorn/last30days-skill, commit `64b1f006f800640022ce07f51de5ce56aad34b76` (cloned
  22/11/2026, read only, never run).
- Not reused: everything that reads browser cookies or sessions (`reddit_session`, X `AUTH_TOKEN`/`CT0`,
  `scripts/lib/vendor/bird-search/`), paid scrapers, images.
- Files of Sklubot with portions adapted from it: `server/src/researchsignals.ts` (from `scripts/lib/relevance.py`,
  `dates.py`, the rank blend of `hackernews.py`) and `server/src/researchsources.ts` (from `scripts/lib/hackernews.py`
  and `polymarket.py`).

```text
MIT License

Copyright (c) 2026 Matt Van Horn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## meta/astryx — MIT License

- Source: https://github.com/meta/astryx, commit `fa22c93d4370d9081f0ff426f034ceaf1447c8c6` (sparse clone, 22/11/2026,
  never run).
- Adapted (L111): the layouts of the page templates `dashboard-scorecard`, `table-filter`, `form-wizard` and
  `kanban-board` (`packages/cli/assets/templates/pages/`) and the rule "start every page from a template, reread,
  replace hardcoded values" of `plugins/astryx/skills/astryx/SKILL.md`, rewritten as four standalone HTML files without
  any library in `server/skills-library/modeles-statiques/files/` and the skill text beside them.
- Licence text: in `server/skills-library/modeles-statiques/LICENSE.txt` (MIT, Copyright (c) 2026 Meta Platforms, Inc.).

## mjmirza/app-store-compliance — MIT (code) and CC BY 4.0 (content), version before 24/08/2026

- Source: https://github.com/mjmirza/app-store-compliance, commit `943e8556c567950db3e9fd1f9a52ddb1b2e0ba3a`
  (12/08/2026), the last version before the repository moved to a non-free licence (commit `ee18281`, 24/08/2026).
  Only that earlier version was read.
- Adapted (L120): the audit method and the verdict rule of `agent-os/skill/SKILL.md` (CC BY 4.0 content), condensed and
  translated into `server/skills-library/publier-une-appli/`; no script, data file or template was taken.
- Credit, as the licence asks: github.com/mjmirza/app-store-compliance, © 2026 Mirza Iqbal. The licence file of that
  commit is kept unchanged in `server/skills-library/publier-une-appli/LICENSE.txt`.

## Fei2411/DS-Bot — Apache License 2.0 (model, memory, prompt, loop items)

- Source: https://github.com/Fei2411/DS-Bot, commit `d104d9ca18d69a35460f14e15dff4d553181433a` (cloned 22/11/2026,
  read only, never run; the clone was deleted afterwards).
- Licence: Apache License, Version 2.0 — https://www.apache.org/licenses/LICENSE-2.0 (the full text ships with the
  upstream repository as `LICENSE`). The name « DS Bot », its logos, characters and mascots are NOT used (the licence
  gives no trademark rights).
- Files with code adapted from it (each says what was changed in its first lines):
  - `server/src/llm/imagetext.ts` — `ds-bot/src/host/images.js` and the `OCR_*` constants of `constants.js`.
  - `server/src/nativesearch.ts` — `ds-bot/web-search.js` (readers, the DeepSeek search API entry, skip after refusal);
    its keyless Bing / DuckDuckGo results-page fallback is NOT reused.
  - `server/src/agent/claims.ts` — `ds-bot/src/host/claims.js` and `links.js`.
  - `server/src/agent/memorytidy.ts` — `ds-bot/src/host/memory-tidy.js` and the tidy prompts of `memory-copy.js`.
  - `server/src/agent/compactlines.ts` — `linesFor`, `shorten` and the checkpoint idea of `ds-bot/src/host/steward.js`.
  - `server/src/agent/teamrules.ts` — lines of `TEAM_RULES` in `ds-bot/src/host/prompt.js` and of
    `skills/ds-bot-manual/references/tasks.md`.
  - Ideas only (our own code): pinned notes and end dates (`memory-entries.js`) in `server/src/agent/memorymarks.ts`,
    group memory in `server/src/agent/roommemory.ts`.
- None of these files comes from the parts of DS-Bot that carry another licence (dsh-im, DeepSeek Harness, DSH Remote).
- Upstream NOTICE file, the part that covers the code reused here, reproduced as required by section 4(d):

```text
DS Bot
Copyright 2026 Fei2411 and the DS Bot contributors

This product is licensed under the Apache License, Version 2.0 (see LICENSE).
```

## Fei2411/DS-Bot — Apache License 2.0 (channels, chat views, browser items)

- Source: https://github.com/Fei2411/DS-Bot, commit `d104d9ca18d69a35460f14e15dff4d553181433a` (cloned 22/11/2026 into a
  separate folder, read only, never run; the clone was deleted afterwards). Licence: Apache License, Version 2.0 —
  https://www.apache.org/licenses/LICENSE-2.0. The name « DS Bot », its logos, characters and mascots are NOT used.
- Files with code adapted from it (each says what was changed in its first lines):
  - `server/src/channelgroups.ts` — the group gating of `ds-bot/src/host/im/index.js` (`onMessage`: a group message only
    when the bot is mentioned, an unbound group told once to be set up, a paired sender required).
  - `server/src/channelretry.ts` — `ds-bot/src/host/im/platforms/retry.js` (growing waits between reconnections).
  - `server/src/agent/deletecheck.ts` — the delete check of `clickWithOptions` / `clearPendingDelete` in
    `ds-bot/src/host/browser/session.js`.
  - `server/src/browser-downloads.ts` — `finishDownload` / `reserveDownloadPath` of `ds-bot/src/host/browser/session.js`
    (rewritten in Python on the Chrome DevTools Protocol).
  - Ideas only (our own code): `server/src/agent/viewcard.ts`, `server/src/viewtypes.ts` and
    `web/src/components/ViewCard.tsx` (show_view and its widget cell: DS-Bot's schema and renderer live in the outside npm
    package `deep-view`, which is not in that repository and was not read or copied).
- The group gating of `im/index.js` sits next to code that DS-Bot's NOTICE credits to dsh-im
  (https://github.com/xmanrui/dsh-im, MIT License, Copyright (c) 2026 xmanrui); that notice is kept here too:

```text
DS Bot
Copyright 2026 Fei2411 and the DS Bot contributors

This product is licensed under the Apache License, Version 2.0 (see LICENSE).

dsh-im (https://github.com/xmanrui/dsh-im)
MIT License, Copyright (c) 2026 xmanrui

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## milind-soni/OpenMausBot — Apache License 2.0 (group holds and per-member time limit, code adapted)

- Source: https://github.com/milind-soni/OpenMausBot, commit `6ef53dd808eecd0669edd5e639f151fca87b246c` (cloned
  23/11/2026, files `server/room-holds.ts` and `server/room-turn-timeout.ts` only), Copyright 2026 Milind Soni and
  OpenMausBot contributors, Apache License 2.0 — https://www.apache.org/licenses/LICENSE-2.0.
- Adapted in `server/src/agent/roomholds.ts` (L155): `maskQuotedAndCode`, the stop-word placement next to a mention,
  `classifyHoldDirective` / applying holds, and the limit range check of the per-member time limit. Modified for
  Sklubot: French stop and resume words, holds stored in SQLite (kept after a restart), a typed « reprends @Bot »,
  the time limit as a watchdog over Sklubot's live state instead of engine events, texts in the owner's language.
- Upstream NOTICE (first lines, reproduced as required by section 4(d) of the licence):

```text
OpenMausBot
Copyright 2026 Milind Soni and OpenMausBot contributors

OpenMausBot was relicensed from the MIT License to the Apache License,
Version 2.0, with the consent of all contributors whose copyright was
incorporated before the transition.
```

  (The rest of the upstream NOTICE concerns T3 Code portions and other parts that Sklubot does not use.)

## thomasbek3/hermes-bot-kit — MIT License (screen viewer)

- Source: https://github.com/thomasbek3/hermes-bot-kit, commit `ae8a590e5ac21fdbdf77dc4ddc030e59acd15a68` (cloned
  23/11/2026, `computer-viewer/plugin.js` only; its vendored noVNC copy under MPL-2.0 was not used).
- Copyright (c) 2026 Thomas Bekkers. MIT License: permission is hereby granted, free of charge, to any person obtaining a
  copy of this software and associated documentation files, to deal in the Software without restriction, provided the
  copyright notice and this permission notice are included in all copies or substantial portions of the Software. THE
  SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
- Adapted in `web/src/lib/reconnect.ts` (L149): the reconnect delays (1, 2, 4, 8, 15 s, 5 tries), pasting the
  clipboard into the remote screen and saving a capture. Modified for Sklubot: pure functions, a paste that also sends
  Ctrl+V, a capture named after the bot, French messages.

## vercel-labs/agent-desktop — Apache License 2.0 (Relais accessibility tree, L164)

- Source: https://github.com/vercel-labs/agent-desktop, commit `e8934a5e95e1d212c74ead95cd3e4701c04eca31` (cloned 23/11/2026).
- Licence: Apache License, Version 2.0 — https://www.apache.org/licenses/LICENSE-2.0 (full text in the upstream `LICENSE`).
  Copyright Vercel, Inc. The upstream repository ships no NOTICE file.
- Adapted in `companion/src/main/capabilities/accessibility.js`: the canonical role vocabulary and the list of
  interactive roles (`crates/core/src/tree/roles.rs`), the macOS AXRole / AXSubrole tables (`crates/macos/src/tree/roles.rs`),
  the Windows UI Automation ControlType table and its pattern refinements (`crates/windows/src/tree/roles.rs`), and the
  rule that a reference belongs to its snapshot. Modified: rewritten in JavaScript; the tree is read by osascript (JXA)
  and PowerShell instead of the Rust adapters; no CLI, no telemetry; secure-field values never read; every action goes
  through the Relais safety rules.

## Operational-Transformation/ot.js — MIT License (shared documents, L178)

- Source: https://github.com/Operational-Transformation/ot.js, commit `e9a3a0e214dd6c001e25515274bae0842a8415f2`.
- Adapted in `server/src/clientshared/textop.ts` (TextOperation: retain / insert / delete, apply, invert, compose,
  transform; the client states of `lib/client.js`). Modified: TypeScript, input validation, `diffOp` and
  `transformIndex` added, no undo-manager or socket adapters.

```text
Copyright © 2012-2014 Tim Baumann, http://timbaumann.info

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## KaTeX/KaTeX — MIT License (formulas in the chat, L147)

- Source: https://github.com/KaTeX/KaTeX, npm package `katex@0.16.22`, file `dist/katex.mjs`, copied unmodified (except a
  header comment) to `web/vendor/katex/katex.mjs`; its licence is `web/vendor/katex/LICENSE`.
- Copyright (c) 2013-2020 Khan Academy and other contributors. MIT License.
- Use: loaded only when a message holds a formula; MathML output only, no links (`web/src/lib/mathrender.ts`).

## Anil-matcha/Open-Generative-AI — MIT License (Wan2GP client and catalogue, camera words, refund notice)

- Source: https://github.com/Anil-matcha/Open-Generative-AI, commit `6f726e6539b06bb2f4288f20480c116e7173a06d` (cloned
  23/11/2026, read only, never run, deleted after).
- Adapted files (each starts with its own attribution header):
  - `server/src/wan2gp.ts` ← `electron/lib/wan2gpMcp.js`, `electron/lib/wan2gpCatalog.js`,
    `electron/lib/wan2gpModelAvailability.js`: TypeScript, injected transport (an address or the Sklubot Relais), polling
    split from submission so a run resumes by its job id, same-origin check on transfer addresses, Sklubot client name.
  - `server/src/camerawords.ts` ← `src/lib/promptUtils.js` and the camera-movement names of
    `packages/studio/src/models.js` ("Motion Controls"): ids with French and English labels, gimmick entries and quality
    tags dropped, words appended to the bot's own prompt only.
  - `server/src/mediacost.ts` (`refundNotice`) ← `appendGenerationRefundNotice` of
    `packages/studio/src/utils/generationLifecycle.js`: our own reservation release instead of MuAPI credits.
- Not reused (excluded on purpose): watermark removers, "spicy" / reduced-filter models, body swap / recast / lip-sync
  without consent, MuAPI-only or unofficial models, MuAPI itself, the demo thumbnails and videos of its CDNs, README texts,
  the product's name and logo.
- Upstream licence:

```text
MIT License

Copyright (c) 2026 Open Generative AI Contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Page audit and diagram tools of the bot's computer image (L115) — installed unmodified, not copied into Sklubot

Installed by `docker/desktop/Dockerfile` with `npm ci` from `docker/desktop/web-tools/package-lock.json` (every package
pinned there, with its own licence file inside `node_modules`). None of their code is copied into Sklubot's sources;
`docker/desktop/sklubot-axe` and `server/src/pageaudit.ts` are our own code calling their documented interfaces.

- **Lighthouse 13.6.0** — https://github.com/GoogleChrome/lighthouse — Apache License 2.0, Copyright Google LLC.
  Modification of the installed tree: its error-reporting SDK (`@sentry/*` and `sentry`, which Lighthouse imports only
  when `--enable-error-reporting` is on) is deleted after installation, so reports can never be sent; `sentry` is under
  FSL-1.1-Apache-2.0 and is not shipped.
- **axe-core 4.14.1** (and the copy 4.14.0 that Lighthouse pins) — https://github.com/dequelabs/axe-core — Mozilla Public
  License 2.0, Copyright Deque Systems, Inc. Unmodified; its source is available at that address and in the package
  itself. Third-party parts listed in its `LICENSE-3RD-PARTY.txt` (MIT, e.g. colorjs.io © 2021 Lea Verou, Chris Lilley).
- **Puppeteer / puppeteer-core 25.18.1** — https://github.com/puppeteer/puppeteer — Apache License 2.0, Copyright Google
  Inc. Installed with `--ignore-scripts`: no browser is downloaded.
- **mermaid-cli 12.2.0** (`mmdc`) — https://github.com/mermaid-js/mermaid-cli — MIT License, Copyright (c) 2017-2026
  Tyler Long, Mindaugas Laganeckas, Alois Klink; with **mermaid 12.3.0** — https://github.com/mermaid-js/mermaid — MIT
  License, Copyright (c) 2014 - 2022 Knut Sveidqvist. Among mermaid's dependencies: elkjs (EPL-2.0 OR GPL-3.0-or-later,
  used under EPL-2.0, unmodified), DOMPurify (MPL-2.0 OR Apache-2.0), the Open Sans and Recursive fonts (SIL OFL 1.1) and
  Font Awesome Free by Fonticons, Inc. (CC BY 4.0 icons, OFL 1.1 fonts, MIT code). The musl builds of `@napi-rs/canvas` and of
  `@oxc-parser/binding` are deleted (this image uses glibc).
- **chrome-devtools-mcp 1.14.0** — https://github.com/ChromeDevTools/chrome-devtools-mcp — Apache License 2.0, Copyright
  Google LLC. Unmodified; usage statistics and update checks off (`CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS`,
  `CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS`, `--no-usage-statistics`, `--no-performance-crux`).
- The rest of the tree (about 280 packages) is MIT, ISC, Apache-2.0, BSD-2/3-Clause, BlueOak-1.0.0, 0BSD, Unlicense or
  CC0-1.0, as recorded per package in the lockfile.

## MasterKale/SimpleWebAuthn and levischuck/tiny-cbor — MIT License (passkeys, L44)

- Sources: `@simplewebauthn/server` 14.1.0 (https://github.com/MasterKale/SimpleWebAuthn, commit
  `01d1a640d5ded4fced0b45a9d806fd0ff44ad244`), `@simplewebauthn/browser` 14.0.0 (same repository, commit
  `83f87addc67b652ff5b84e681669451648216ef6`), `@levischuck/tiny-cbor` 0.2.11 (https://github.com/levischuck/tiny-cbor,
  commit `3dfd6c890abf450966fc0349dd2ebb94a30144bb`); read from their npm packages on 25/11/2026, not installed.
- Adapted in `server/src/webauthn.ts` (order of the registration and authentication checks, authenticator data parser,
  COSE constants, CBOR decoder) and `web/src/lib/webauthn.ts` (options and
  answers between JSON and the browser's WebAuthn calls, base64url helpers). Modified for Sklubot: TypeScript without
  dependencies, keys and signatures through node:crypto, decoding only with a depth limit, user verification always
  required, no metadata service, attestation other than "none" / self "packed" not checked, no autofill or abort service.
- Licence text (both projects, MIT):

```text
MIT License

Copyright (c) 2020 Matthew Miller            (SimpleWebAuthn)
Copyright (c) 2025 Levi                       (tiny-cbor)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## mermaid-js/mermaid 12.3.0 — MIT (served to pages by Sklubot, `server/runtime/mermaid@12.3.0/`)

- Source: the package published on npm, https://registry.npmjs.org/mermaid/-/mermaid-12.3.0.tgz (integrity
  `sha512-4113TdXeLAsMruJ79OpFL5O8+LTFXhQqZ260rF3tgUmiNAtRm4Uume04I+65PRN6yZ69J4f8rVYWW8zRk65UYw==`, the same version as
  the bot computer's `docker/desktop/web-tools`). Copied unchanged: `dist/mermaid.min.js` and `LICENSE` (Copyright (c)
  2014 - 2022 Knut Sveidqvist, MIT). Not modified; Sklubot serves it at `/runtime/mermaid@12.3.0/mermaid.min.js` and
  checks its fingerprint against `server/runtime/manifest.json` before serving (`server/src/runtimelibs.ts`).
- The file bundles mermaid's own dependencies, under their licences: DOMPurify (Apache-2.0 or MPL-2.0, its notice is
  kept inside the file), d3 and d3-sankey (ISC), dagre-d3-es, cytoscape and its layouts, elkjs (EPL-2.0), KaTeX,
  marked, roughjs, stylis, khroma, dayjs, chevrotain (Apache-2.0), es-toolkit, @braintree/sanitize-url,
  @iconify/utils, @upsetjs/venn.js, ts-dedent and @mermaid-js/parser (MIT unless said otherwise). Their texts ship with
  the npm packages named above.

## QR Code generator library (Project Nayuki) — MIT

`server/src/qrcodegen.ts` is adapted from https://github.com/nayuki/QR-Code-generator (typescript-javascript/qrcodegen.ts,
commit 9a217d443937f60cc56c1458c39a211d7f2d3af5). Modified for Sklubot: namespaces exported as an ES module, blank lines
compacted, an SVG helper (`qrSvg`) added. The upstream copyright and MIT permission notice are kept at the top of the file:

Copyright (c) Project Nayuki. (MIT License) https://www.nayuki.io/page/qr-code-generator-library
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice
shall be included in all copies or substantial portions of the Software. The Software is provided "as is", without
warranty of any kind, express or implied, including but not limited to the warranties of merchantability, fitness for a
particular purpose and noninfringement. In no event shall the authors or copyright holders be liable for any claim,
damages or other liability, whether in an action of contract, tort or otherwise, arising from, out of or in connection
with the Software or the use or other dealings in the Software.

## Bricolage Grotesque — SIL Open Font License 1.1 (display font of the public pages)

`web/public/fonts/bricolage-grotesque-latin.woff2` and `bricolage-grotesque-latin-ext.woff2`: the variable font
(optical size and weight axes), Latin and Latin Extended subsets, unmodified, as packaged by Fontsource
(`@fontsource-variable/bricolage-grotesque` 5.3.1, files `*-opsz-normal.woff2`). Copyright 2022 The Bricolage Grotesque
Project Authors (https://github.com/ateliertriay/bricolage). Licensed under the SIL Open Font License, Version 1.1; the
full licence is next to the files (`web/public/fonts/OFL-Bricolage-Grotesque.txt`). Served from this server only
(`font-src 'self'`), declared in `web/src/styles/fonts.css`: titles of the app and of the public pages.

## Geist — SIL Open Font License 1.1 (interface font)

`web/public/fonts/geist-latin-wght-normal.woff2` and `geist-latin-ext-wght-normal.woff2`: the variable font (weight
axis), Latin and Latin Extended subsets, unmodified, as packaged by Fontsource (`@fontsource-variable/geist` 5.3.1,
files `*-wght-normal.woff2`). Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font). Licensed
under the SIL Open Font License, Version 1.1; the full licence is next to the files (`web/public/fonts/OFL-Geist.txt`).
Served from this server only (`font-src 'self'`), declared in `web/src/styles/fonts.css`: text and titles of the app.

## Geist Mono — SIL Open Font License 1.1 (code font)

`web/public/fonts/geist-mono-latin-wght-normal.woff2` and `geist-mono-latin-ext-wght-normal.woff2`: the variable font
(weight axis), Latin and Latin Extended subsets, unmodified, as packaged by Fontsource (`@fontsource-variable/geist-mono`
5.3.1). Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font). Licensed under the SIL Open Font
License, Version 1.1; the full licence is next to the files (`web/public/fonts/OFL-Geist-Mono.txt`). Served from this
server only (`font-src 'self'`), declared in `web/src/styles/fonts.css`.

## Inter — SIL Open Font License 1.1 (fallback interface font)

`web/public/fonts/inter-latin-wght-normal.woff2` and `inter-latin-ext-wght-normal.woff2`: the variable font (weight
axis), Latin and Latin Extended subsets, unmodified, as packaged by Fontsource (`@fontsource-variable/inter`, files
`*-wght-normal.woff2`). Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter). Licensed under the SIL
Open Font License, Version 1.1; the full licence is next to the files (`web/public/fonts/OFL-Inter.txt`). Served from
this server only (`font-src 'self'`), declared in `web/src/styles/fonts.css`.

## JetBrains Mono — SIL Open Font License 1.1 (code font)

`web/public/fonts/jetbrains-mono-latin-wght-normal.woff2` and `jetbrains-mono-latin-ext-wght-normal.woff2`: the
variable font (weight axis), Latin and Latin Extended subsets, unmodified, as packaged by Fontsource
(`@fontsource-variable/jetbrains-mono` 5.3.1). Copyright 2020 The JetBrains Mono Project Authors
(https://github.com/JetBrains/JetBrainsMono). Licensed under the SIL Open Font License, Version 1.1; the full licence is
next to the files (`web/public/fonts/OFL-JetBrains-Mono.txt`). Served from this server only (`font-src 'self'`),
declared in `web/src/styles/fonts.css`.

## Video Studio engines of the bot's computer image — installed or checked out unmodified, not copied into Sklubot

Installed by `docker/desktop/Dockerfile` or prepared at a pinned revision by `server/src/videoworkflows.ts`. Sklubot's
own code calls their documented interfaces; none of their code is copied into Sklubot's sources.

- **HyperFrames** — https://github.com/heygen-com/hyperframes (revision 35eee87) — Apache License 2.0. Renders the
  Studio's animated timeline overlay on the bot desktop.
- **librosa 0.11.0** — https://github.com/librosa/librosa — ISC License, Copyright (c) 2013–2026 librosa development
  team. Tempo, beat and onset analysis for `video_studio_audio_rhythm`.
- **MoneyPrinterTurbo** — https://github.com/harry0703/MoneyPrinterTurbo (revision 92e0f9a) — MIT License,
  Copyright (c) 2024 Harry. Local MP4 assembly of Studio projects.

## xtermjs/xterm.js — MIT

- Source: https://github.com/xtermjs/xterm.js/tree/6.0.0; dependency `@xterm/xterm` version `6.0.0`.
- Used as a bundled read-only terminal snapshot renderer; our native owner API remains authoritative.

```text
Copyright (c) 2017-2019, The xterm.js authors (https://github.com/xtermjs/xterm.js)
Copyright (c) 2014-2016, SourceLair Private Company (https://www.sourcelair.com)
Copyright (c) 2012-2013, Christopher Jeffrey (https://github.com/chjj/)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## FFmpeg and libx264 — Debian `ffmpeg` package of the bot computer image (recorded 14/12/2026)

- Installed by `docker/desktop/Dockerfile` (Debian `ffmpeg` package, with `libx264`); used by the Studio render
  templates (`server/templates/moneyprinter/render.py`: libx264 H.264 encodes, loudnorm finish). FFmpeg's
  full-featured builds are licensed GPL-2.0-or-later (with libx264 enabled) — https://ffmpeg.org/legal.html;
  corresponding source: the Debian `ffmpeg` source package (https://sources.debian.org/src/ffmpeg/). Recorded
  during the commercial-readiness licence audit (14/12/2026); the distribution terms for a closed commercial
  build (source correspondence for the ffmpeg binary, or an LGPL-only build without libx264) are the operator's
  decision and are NOT settled by this notice.

## sharp / libvips — Apache-2.0 wrapper, LGPL-3.0-or-later platform binaries

- `sharp` 0.35.5 (https://github.com/lovell/sharp) is licensed Apache-2.0; its `@img/sharp-*` platform packages
  (prebuilt libvips) are licensed `Apache-2.0 AND LGPL-3.0-or-later`. Used server-side for image processing.

## noVNC — MPL-2.0

- `@novnc/novnc` 1.5.0 (https://github.com/novnc/noVNC) — Mozilla Public License 2.0. Web remote-screen client
  for the bots' computers; unmodified npm package.

## DOMPurify — MPL-2.0 OR Apache-2.0 (used under Apache-2.0)

- `dompurify` 3.5.1 — dual-licensed (Mozilla Public License 2.0 OR Apache License 2.0); Sklubot uses it under
  Apache-2.0. (Also bundled inside the served mermaid build, see above.)

## lightningcss — MPL-2.0 (build-time only)

- `lightningcss` (transitive build dependency of the web toolchain) — Mozilla Public License 2.0. Build-time
  only; no lightningcss code ships in the served application.

## Voices and speech models of the server voice — separate services, unmodified

Sklubot sends them text or sound over HTTP; none of their code is copied into it. Which bot gets which voice, and how
each licence was read: `docs/VOIX.md`.

### Piper — engine GPL-3.0, voices CC BY 4.0 and CC BY-SA 4.0 (`docker/piper`)

- Engine: `piper-tts` 1.8.0, OHF-Voice/piper1-gpl (https://github.com/OHF-Voice/piper1-gpl), GPL-3.0, its own service.
- Voices, from https://huggingface.co/rhasspy/piper-voices (each model's `MODEL_CARD`), shipped unmodified:

| Model | Licence | Data |
|---|---|---|
| `fr_FR-siwis-medium` | CC BY 4.0 | SIWIS, University of Edinburgh (DataShare 10283/2353); fine-tuned from hifi_tts_92 (Hi-Fi TTS, CC BY 4.0) |
| `fr_FR-upmc-medium` | CC BY-SA 4.0 | UPMC "pierre", MaryTTS (https://github.com/marytts/upmc-pierre-data) |
| `fr_FR-mls-medium` | CC BY 4.0 | Multilingual LibriSpeech (https://www.openslr.org/94/) |
| `en_GB-vctk-medium` | CC BY 4.0 | CSTR VCTK Corpus, University of Edinburgh |

### Kokoro — Apache License 2.0

- Server: Kokoro-FastAPI (https://github.com/remsky/Kokoro-FastAPI), Apache-2.0, official image, unmodified.
- Model and voices: Kokoro-82M (https://huggingface.co/hexgrad/Kokoro-82M), Apache-2.0. The French voice `ff_siwis`
  comes from the SIWIS data (CC BY 4.0).

### Pocket TTS (Kyutai) — engine MIT, weights CC BY 4.0 (`docker/pocket`)

- Engine: the official binary of https://github.com/kyutai-labs/pocket-tts, MIT, unmodified.
- Weights: https://huggingface.co/kyutai/pocket-tts, CC BY 4.0, by Kyutai.
- Voices: https://huggingface.co/kyutai/tts-voices, by Kyutai; that page gives the origin and the licence of each one
  (those recorded from the VCTK corpus are CC BY 4.0). The voices marked for non-commercial use only (`expresso/`,
  `ears/`) are not offered. See `docker/pocket/NOTICE.md`.

### Whisper (speech to text) — MIT

- Server: whisper.cpp (https://github.com/ggml-org/whisper.cpp), MIT, official image, unmodified.
- Model: Whisper weights by OpenAI, MIT, converted for whisper.cpp (https://huggingface.co/ggerganov/whisper.cpp).

### OmniVoice — laboratory only, off by default

- Its weights are CC BY-NC: not for a commercial service. See `docker/omnivoice/NOTICE.md`.
