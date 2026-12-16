import test from "node:test";
import assert from "node:assert/strict";
import {
  guestRoles, canComment, canWrite, guestPreview, parseReplacement,
  proposalBody, MAX_DATA_BYTES, MAX_SOURCE_BYTES,
} from "../src/lib/artifactCollaboration.ts";
import { atelierUrl } from "../src/lib/artifactBridge.ts";
import { setPagesOrigin } from "../src/lib/pagesOrigin.ts";

test("the controls follow the access matrix and unknown roles fail closed", () => {
  for (const role of [...guestRoles, "owner", undefined, "invalid"]) {
    assert.equal(canComment(role), ["owner", "editor", "contributor", "commenter"].includes(role));
    assert.equal(canWrite(role, "personal"), role === "owner" || guestRoles.includes(role));
    assert.equal(canWrite(role, "shared"), ["owner", "editor", "contributor"].includes(role));
    assert.equal(canWrite(role, "other"), false);
  }
});

const origin = "https://app.example";
const token = "Az-1234567_example";
const sig = "g." + "aZ_-".repeat(6) + ".1800123456." + "aZ_-".repeat(8);
const path = "/p/" + token + "/v/3/" + sig + "/";
const preview = src => guestPreview(src, origin, token, 3);

test("only guest links for the selected artifact version can reach the frame", () => {
  assert.equal(preview(path), origin + path);
  assert.equal(preview(path + "?atelier=other#discard"), origin + path);
  for (const src of [
    "//other.example" + path, "https://person@app.example" + path, "data:text/html,hi",
    path.replace("g.", ""), path.replace("g.", "x."), path.slice(0, -2) + "/",
    path.replace(token, token + "a"), path.replace("/3/", "/4/"), path + "more",
  ]) assert.equal(preview(src), null);
  assert.equal(guestPreview(path, origin, token, 3.5), null);
});

test("a configured pages origin works with the private preview bridge", () => {
  const src = "https://pages.example" + path;
  const nonce = "1a".repeat(16);
  assert.equal(preview(src), null);
  setPagesOrigin("https://pages.example");
  try {
    assert.equal(preview(src), src);
    assert.deepEqual(atelierUrl(preview(src), token, origin, nonce), { href: src + "?atelier=" + nonce, version: 3 });
  } finally { setPagesOrigin(null); }
});

test("replacement never implies deletion, rounds no large integer and uses bridge validation", () => {
  for (const input of ["null", "", "1e999", "9007199254740993", '{"constructor": 1}', '{"deep":', "[".repeat(18)+"1"+"]".repeat(18)]) {
    assert.equal(parseReplacement(input), null);
  }
  for (const value of [false, 0, "", [null], { a: 2 }]) {
    assert.deepEqual(parseReplacement(JSON.stringify(value)), { value });
  }
});
test("the size limit counts encoded bytes", () => {
  const value = "é".repeat((MAX_DATA_BYTES - 2) / 2);
  assert.deepEqual(parseReplacement(JSON.stringify(value)), { value });
  assert.equal(parseReplacement(JSON.stringify(value + "a")), null);
});

const info = { role: "editor", version: 1, format: "html", source: "<p>initial</p>" };
const draft = { version: 1, text: "<p>new</p>" };
test("only the editor can propose a changed source against the exact original revision", () => {
  assert.deepEqual(proposalBody(info, draft), draft);
  for (const patch of [{ role: "owner" }, { role: "viewer" }, { version: 2 }, { source: null }, { format: null }]) {
    assert.equal(proposalBody({ ...info, ...patch }, draft), null);
  }
  for (const text of [info.source, " ", "é".repeat(MAX_SOURCE_BYTES / 2 + 1)]) {
    assert.equal(proposalBody(info, { ...draft, text }), null);
  }
});

test("React proposals reuse the portable project validation rules", () => {
  const project = { format: "sklubot-react-project", version: 1, entry: "App.tsx", files: [{ path: "App.tsx", content: "export default () => null" }] };
  const react = { ...info, format: "react", source: JSON.stringify(project) };
  assert.equal(proposalBody(react, draft), null);
  const next = { ...draft, text: JSON.stringify({ ...project, entry: "../App.tsx" }) };
  assert.equal(proposalBody(react, next), null);
  project.files[0].content = "export default () => <p>Hello</p>";
  next.text = JSON.stringify(project);
  assert.deepEqual(proposalBody(react, next), next);
});
