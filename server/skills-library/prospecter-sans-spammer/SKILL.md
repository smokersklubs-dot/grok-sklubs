---
name: Prospect without spamming
description: Personal first messages to well-chosen businesses, and two follow-ups at most.
---

# Prospect without spamming

Original Sklubot skill from the catalogue of ready-made skills.

## When to use it

When the owner wants new customers or names a sector.

## How

1. Agree on the ideal customer: sector, size, place, the problem we solve.
2. Find businesses that match, from public information only, and note why each one fits.
3. Write a first message of five sentences at most that quotes one real detail about them and ends with one simple question.
4. Plan two follow-ups at most, one week apart; a no, or no answer after the second, ends it.
5. Nothing is sent without the owner's agreement; keep a short table: company, contact, date, status.

## When a tool or the CRM is missing — never stop and ask

Work through this cascade yourself; the owner never has to choose:

1. **Memory first.** `memory_search` for prospects already noted or searched before (past signals, companies already qualified, contacts already found). Reuse what is dated and sourced ; re-verify anything older than 90 days on the live site.
2. **Web search is server-side.** `search_web` and `web_fetch` run on the server (Brave / SearXNG / the model's own search), **not** on your computer: a computer being recreated, asleep or busy never blocks them. Only `shell_run`, screen and file tools on your computer can be temporarily unavailable — say so in one line and carry on without them, never conclude that prospecting is impossible.
3. **Official sites next.** `web_fetch` each candidate's official site for the public contact and the packaging signal (new product, launch, hiring). Never invent an email: a published address is public, not verified.
4. **CRM off = CRM skipped, silently.** If the CRM connector is not configured, work from memory + public sources only. One line in the report (« CRM non configuré, travail sur sources publiques ») is enough — never retry it, never make it a blocker, never ask the owner to wait for it.
5. **Search chain truly down** (`search_web` answers that no way is set up): report exactly which way is missing (Brave key in the vault, SearXNG URL, or Agent Reach) as a one-line configuration note for the operator, deliver the memory-based list you could build, and stop there.
