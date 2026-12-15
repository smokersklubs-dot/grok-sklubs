# COM19 — Commercial provider discovery foundation

This is an operator-only catalogue of public supplier leads and a EUR micro-unit price simulation, not a marketplace launch. No entry establishes commercial rights, availability, an SKU or a live price. All entries start with sale and execution disabled. No network request, supplier account, paid call, background refresh or payment is introduced.

## Existing components — reuse, do not duplicate
- providers.ts: owned/free/paid fallback chain; existing remembered paid consent is NOT sufficient for a new external purchase.
- thirdparty.ts: micro-USD reservation, usage settlement, existing idempotency; not evidence of cleared cash or a binding provider order.
- pricerefresh.ts, providercredit.ts, usage.ts: source-specific pricing and balance checks.
- hosted.ts / credits.ts / billing: customer and payment records; credits are not automatically cleared cash.
- universal-operation-contract.ts / universal-capability-source.ts: capability preflight; never a spending grant.
- creative-compute-* / CM07: existing resource routing, not to be rebuilt.

## Operator API (hosted mode only)
GET /api/admin/provider-catalog: discovery records, no tenant data, prices or credentials.
POST /api/admin/provider-catalog/price-preview: hypothetical EUR micro-unit calculation (excluding tax). Input: supplierMicros, fixedMicros, reserveBps, marginBps, paymentFeeBps; all nonnegative integers. Returns a preview, not a sale price, quote, or permission to spend. No database or external side effect. Existing operator authorization and hosted-mode guard apply.

## Next acceptance gates (COM07, COM12, COM19)
1. Document each actual contract, rights (resale vs embedded vs BYOK vs referral), geographic and OS licence restrictions, deposit/minimum, renewal, DPA, source and verification date. No seller enabled by a public lead.
2. Select a single first adapter after contract acceptance; implement read-only SKU, availability and dated pricing with explicit currency, unit, validity, taxes, fees, storage and minimum term. Fail closed if unknown, expired or changed.
3. Extend the existing approval/ledger path: exact tenant, mission, provider, SKU, price ceiling, currency, recurring terms, expiry and immutable operation ID; separate approval for budget increase and purchase. Always require explicit client approval for external purchase, even when within budget. No silent payment, no fallback to another paid supplier without consent. Do not equate prepaid credits or payment confirmation with cleared funds.
4. Reserve actual cleared funds atomically alongside the existing budget controls. Reserve margin, refund risk and total recurring commitments. No owner advance beyond the approved infrastructure budget. Never automatically retry a potentially charged operation with unknown outcome: reconcile using provider order ID.
5. Provision, observe, reconcile, suspend, cancel, renew and refund according to the agreed terms. Test isolation, races, duplicates, unknown outcomes, cost changes, chargebacks, outages, stop and restart. Kill switch per supplier. No live purchase without separate owner approval.
6. All companions and missions use the same provider and authorization path. No second billing or orchestration engine. Keep unlimited logical companions independent of CPU, storage and concurrent execution capacity. Preserve existing interfaces and DA.
7. For public access and commercial launch, require the existing COM24 release gates, actual provider contract, working adapter and sandbox/live acceptance with authorized funding. Do not represent discovery data as an active offer.

This tranche changes no existing customer plan, subscription, model, payment provider, user-facing UI, or deployment. Test execution and CI must be recorded separately.
