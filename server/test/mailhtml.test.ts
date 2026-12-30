import assert from "node:assert/strict";
import { test } from "node:test";
import { mailHtml } from "../src/mailhtml.js";

// The HTML part of the account e-mails: built from the plain text, every word escaped, one button to the server's link.
test("mailHtml: the text escaped, the link as a blue button and written out, the button in the account's language", () => {
  const link = "https://sklubot.example/?verify_email=abc%2Bdef";
  const text = `Bonjour,\n\nPour confirmer <ton> adresse, ouvre ce lien :\n${link}\n\nSi ce n'est pas toi, ignore cet e-mail.\n\n— Sklubot (https://sklubot.example)`;
  const html = mailHtml(text, link, "verify", "fr", "https://sklubot.example/icon-192.png");
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes("<title>Ollobu</title>"));
  assert.ok(html.includes("— Sklubot (https://sklubot.example)"), "free-form content stays intact");
  assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
  assert.ok(html.includes("max-width:560px"));
  assert.ok(html.includes("background:#1d5bff"));
  assert.ok(html.includes("Confirmer mon adresse"));
  assert.ok(html.includes("&lt;ton&gt;") && !html.includes("<ton>"), "text escaped");
  assert.equal(html.split(`href="${link}"`).length - 1, 2, "the button and the written-out link");
  assert.ok(html.includes("ce n&#39;est pas toi"));
  assert.ok(html.includes('src="https://sklubot.example/icon-192.png"'));
  assert.equal(mailHtml(text, link, "verify", "en", "x").includes("Confirm my address"), true);
});

test("mailHtml: a link that is not http(s) never becomes an href", () => {
  const html = mailHtml("Hi\n\njavascript:alert(1)\n\nBye", "javascript:alert(1)", "signIn", "en", "https://x.example/icon-192.png");
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(html.includes('href="#"'));
});
