import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeStarterDraft } from "../src/lib/starterDraft.ts";

test("empty draft accepts suggestion", () => assert.equal(mergeStarterDraft("", "Mission"), "Mission"));
test("existing draft is preserved exactly", () => assert.equal(mergeStarterDraft("Texte\n ", "Mission"), "Texte\n \n\nMission"));
test("empty suggestion leaves draft unchanged", () => assert.equal(mergeStarterDraft("Texte", "  "), "Texte"));
test("identical suggestion does not duplicate", () => assert.equal(mergeStarterDraft("Mission", "Mission"), "Mission"));
test("repeated appended suggestion does not duplicate", () => assert.equal(mergeStarterDraft("Texte\n\nMission", "Mission"), "Texte\n\nMission"));
test("different suggestions can be combined", () => assert.equal(mergeStarterDraft("Mission A", "Mission B"), "Mission A\n\nMission B"));
