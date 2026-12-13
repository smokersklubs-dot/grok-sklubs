// Social Studio: length counting per network and BIP-340 signatures (Nostr) against the official test vectors.
import assert from "node:assert/strict";
import { test } from "node:test";
import { countChars, validatePost } from "../src/social-text.js";
import { bech32Decode, bech32Encode, schnorrPublicKey, schnorrSign, schnorrVerify } from "../src/social-net-nostr.js";
import { NETWORKS } from "../src/social-registry.js";

test("X counts a URL as 23 and CJK/emoji as 2; Bluesky counts graphemes", () => {
  assert.equal(countChars("hello https://example.com/a/very/long/path?x=1", "x-weighted"), 6 + 23);
  assert.equal(countChars("日本", "x-weighted"), 4);
  assert.equal(countChars("👨‍👩‍👧", "graphemes"), 1);
  assert.equal(countChars("é", "chars"), 1);
});

test("validation: limits, required media, title, options, ALT text warning", () => {
  const ig = validatePost(NETWORKS.instagram.caps, { text: "x", media: [] });
  assert.ok(ig.some((i) => i.code === "needsMedia" && i.blocking));
  const yt = validatePost(NETWORKS.youtube.caps, { text: "x", media: [{ url: "https://a/v.mp4", kind: "video", mime: "video/mp4", name: "v.mp4" }] });
  assert.ok(yt.some((i) => i.code === "needsTitle"));
  const rd = validatePost(NETWORKS.reddit.caps, { text: "x", title: "T", media: [] });
  assert.ok(rd.some((i) => i.code === "needsOption"));
  const bs = validatePost(NETWORKS.bluesky.caps, { text: "a".repeat(301), media: [{ url: "https://a/i.jpg", kind: "image", mime: "image/jpeg", name: "i.jpg" }] });
  assert.deepEqual(bs.map((i) => [i.code, i.blocking]), [["tooLong", true], ["noAlt", false]]);
  const x = validatePost(NETWORKS.x.caps, { text: "ok", media: Array(5).fill({ url: "https://a/i.png", kind: "image", mime: "image/png", name: "i.png", alt: "a" }) });
  assert.ok(x.some((i) => i.code === "tooManyMedia"));
});

test("BIP-340 official vectors 0 and 1, verification, bech32 round trip", () => {
  const h = (s: string) => Buffer.from(s, "hex");
  const sk0 = h("0000000000000000000000000000000000000000000000000000000000000003");
  assert.equal(schnorrPublicKey(sk0).toString("hex").toUpperCase(), "F9308A019258C31049344F85F89D5229B531C845836F99B08601F113BCE036F9");
  const sig0 = schnorrSign(h("00".repeat(32)), sk0, h("00".repeat(32)));
  assert.equal(sig0.toString("hex").toUpperCase(), "E907831F80848D1069A5371B402410364BDF1C5F8307B0084C55F1CE2DCA821525F66A4A85EA8B71E482A74F382D2CE5EBEEE8FDB2172F477DF4900D310536C0");
  const sk1 = h("B7E151628AED2A6ABF7158809CF4F3C762E7160F38B4DA56A784D9045190CFEF");
  const m1 = h("243F6A8885A308D313198A2E03707344A4093822299F31D0082EFA98EC4E6C89");
  const sig1 = schnorrSign(m1, sk1, h("00".repeat(31) + "01"));
  assert.equal(sig1.toString("hex").toUpperCase(), "6896BD60EEAE296DB48A229FF71DFE071BDE413E6D43F917DC8DCF8C78DE33418906D11AC976ABCCB20B091292BFF4EA897EFCB639EA871CFA95F6DE339E4B0A");
  assert.ok(schnorrVerify(m1, schnorrPublicKey(sk1), sig1));
  assert.ok(!schnorrVerify(h("01".repeat(32)), schnorrPublicKey(sk1), sig1));
  const npub = bech32Encode("npub", schnorrPublicKey(sk0));
  assert.deepEqual(bech32Decode(npub).bytes, schnorrPublicKey(sk0));
});
