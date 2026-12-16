import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedFindings, synthesisSources, uniqueResearchSources, type ResearchSource } from "../src/researchevidence.js";

const source = (n: number, text: string): ResearchSource => ({ url: "https://example.com/source-" + n, title: "Source " + n, text });
const finding = (index: number, quote: string, claim = "A reported observation.") => ({ source: index, quote, claim });

test("research checker accepts only source IDs and exact text actually supplied to synthesis", () => {
  const sources = Array.from({length: 13}, (_, i) => source(i, "Visible evidence is in this passage."));
  sources[0].text += " ".repeat(4300) + "Hidden evidence outside the model input.";
  const exposed = synthesisSources(sources);
  assert.equal(exposed.length, 12);
  assert.equal(exposed[0].text.length, 4200);
  const claims = [
    finding(1, "Visible evidence is in this passage."),
    finding(1, "Hidden evidence outside the model input."),
    finding(13, "Visible evidence is in this passage."),
  ];
  const checked = checkedFindings(JSON.stringify(claims), exposed);
  assert.equal(checked.length, 1);
  assert.equal(checked[0].url, sources[0].url);
});

test("research checker rejects partial words and digits, preserves ordinary literal quotes", () => {
  const sources = [source(1, "The revised price is 1500 euros, and the original price was higher.")];
  assert.equal(checkedFindings(JSON.stringify([finding(1, "price is 150")]), sources).length, 0);
  assert.equal(checkedFindings(JSON.stringify([finding(1, "vised price is 1500 euros")]), sources).length, 0);
  assert.equal(checkedFindings(JSON.stringify([finding(1, "price is 1500 euros")]), sources).length, 1);
});

test("duplicated URLs and identical syndicated claims are not separate corroboration", () => {
  const quote = "The published result is 150 units.";
  const a = source(1, quote);
  const b = { ...a, url: a.url + "#copy" };
  const c = { ...a, url: "https://other.example.com/copy" };
  assert.deepEqual(uniqueResearchSources([a, b, c]).map(s => s.url), [a.url, c.url]);
  assert.equal(checkedFindings(JSON.stringify([finding(1, quote), finding(2, quote), finding(3, quote)]), [a, b, c]).length, 1);
});

test("conflicting observed reports from different sources remain available", () => {
  const a = source(1, "The measured price is 150 euros.");
  const b = source(2, "The measured price is 250 euros.");
  const findings = checkedFindings(JSON.stringify([
    finding(1, a.text, "First source reports 150 euros."),
    finding(2, b.text, "Second source reports 250 euros."),
  ]), [a,b]);
  assert.equal(findings.length, 2);
  assert.notEqual(findings[0].url, findings[1].url);
});


test("a real quotation cannot be used to launder an invented numerical claim", () => {
  const s = source(1, "The measured change was −12.5% and the total was 1 500 euros.");
  const quote = s.text;
  const check = (claim: string) => checkedFindings(JSON.stringify([finding(1, quote, claim)]), [s]).length;
  assert.equal(check("The change was -12.5%."), 1);
  assert.equal(check("The total was 1500 euros."), 1);
  assert.equal(check("The change was 12.5%."), 0);
  assert.equal(check("The change was -12.5."), 0);
  assert.equal(check("The change was -125%."), 0);
  assert.equal(check("The total was 150 euros."), 0);
  assert.equal(check("The total was 1500%."), 0);
  assert.equal(check("The total was 1500 euros in 2026."), 0);
  assert.equal(check("A source reports a measured change."), 1);
});
