import assert from "node:assert/strict";
import { test } from "node:test";
import { commercialProviderCatalog, commercialPricePreview } from "../src/commercial-provider-catalog.js";

test("commercial catalogue covers categories with unique ids; no sale or execution is enabled", () => {
  const a = commercialProviderCatalog();
  assert.equal(a.executionAuthorized, false);
  assert.ok(a.suppliers.length >= 100);
  assert.equal(new Set(a.suppliers.map(x => x.id)).size, a.suppliers.length);
  for (const x of a.suppliers) {
    assert.equal(new URL(x.referenceUrl).protocol, "https:");
    assert.equal(x.saleEnabled, false);
    assert.equal(x.executionAuthorized, false);
    assert.equal(x.contractStatus, "unverified");
    assert.equal(x.pricingStatus, "unverified");
    assert.equal(x.sku, null);
  }
  for (const id of ["ovhcloud","macstadium","v2cloud","runpod","openrouter","fal","twilio","r2"]) {
    assert.ok(a.suppliers.some(s => s.id === id), id);
  }
  a.suppliers.length = 0;
  assert.ok(commercialProviderCatalog().suppliers.length >= 100);
});

const sample = { supplierMicros: 10_000_000, fixedMicros: 100_000, reserveBps: 500, marginBps: 3500, paymentFeeBps: 500 };
test("preview conservatively covers costs and target margin with exact micro-unit arithmetic", () => {
  const p = commercialPricePreview(sample);
  assert.equal(p.reserveMicros, 500_000);
  assert.ok(p.contributionMicros * 10_000 >= p.indicativePriceMicros * sample.marginBps);
  assert.equal(p.indicativePriceMicros, p.supplierMicros + p.fixedMicros + p.reserveMicros + p.feeMicros + p.contributionMicros);
  assert.equal(p.executionAuthorized, false);
  assert.equal(p.indicativeOnly, true);
  assert.equal(p.taxIncluded, false);
});
test("tiny and high values retain conservative margin", () => {
  for (const supplierMicros of [1, 19, 1000, 1_000_000_000_000]) {
    const p = commercialPricePreview({...sample, supplierMicros, fixedMicros: 0});
    assert.ok(Number.isSafeInteger(p.indicativePriceMicros));
    assert.ok(BigInt(p.contributionMicros) * BigInt(10_000) >= BigInt(p.indicativePriceMicros) * BigInt(sample.marginBps));
  }
});
test("invalid or impossible input fails closed", () => {
  for (const input of [null, [], {}, {...sample, supplierMicros: -1}, {...sample, supplierMicros: NaN},
    {...sample, supplierMicros: "100"}, {...sample, supplierMicros: 1.5},
    {...sample, supplierMicros: 0, fixedMicros: 0}, {...sample, marginBps: 9000, paymentFeeBps: 1000},
    {...sample, marginBps: 10000}, {...sample, reserveBps: Infinity}, {...sample, approved: true}]) {
    assert.throws(() => commercialPricePreview(input));
  }
});
