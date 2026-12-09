import test from "node:test";import assert from "node:assert/strict";
import {mkdtempSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),"sklubot-rapier-document-"));delete process.env.DB_PATH;
process.env.SESSION_SECRET="synthetic-rapier-document-test-secret";
const {signRapierDocument,verifiedRapierDocument}=await import("../src/creative-rapier-document.js");
test("WASM permission binds exact signed server document, never a marker alone",()=>{const html="<html><body>fixture</body></html>",signed=signRapierDocument(html);assert.equal(verifiedRapierDocument(signed),true);assert.equal(verifiedRapierDocument(html),false);assert.equal(verifiedRapierDocument(signed.replace("fixture","tampered")),false);assert.equal(verifiedRapierDocument(signed+"<script>1</script>"),false);assert.equal(verifiedRapierDocument("<!--sklubot-rapier-v1:"+"0".repeat(64)+"-->"),false);});
