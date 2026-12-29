import assert from "node:assert/strict";
import { test } from "node:test";
import { register } from "tsx/esm/api";

// The actual browser store, with a deferred fetch transport and synthetic accounts only.
const unregister = register();
const { useStore } = await import("../src/store.ts");
const a = { id: "fixture-private-owner", email: "private@example.test", name: "Private" };
const b = { id: "fixture-general-client", email: "public@example.test", name: "General" };
const privateConnector = { id: "private-tool", name: "Private Integration" };
const privateNative = { apps: [], vendors: [], accounts: [{ id: "native-private" }] };
const publicNative = { apps: [], vendors: [], accounts: [] };
const publicConnectors = { connectors: [] };

test("switching accounts discards private integrations before any new response and ignores the earlier account's late responses", async (t) => {
  const prior = useStore.getState();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; useStore.setState(prior); unregister(); });
  const calls = [];
  globalThis.fetch = (url, init) => new Promise(resolve => calls.push({ url, init, resolve }));
  // Hold the normal signedIn() boot fetch. The account transition itself is synchronous.
  useStore.setState({ boot: "ready", user: a, connectors: [privateConnector], connectorsError: "private diagnostic", native: privateNative, loadBots: () => new Promise(() => {}) });
  const pendingA = [useStore.getState().loadConnectors(), useStore.getState().loadNative()];
  void useStore.getState().signedIn(b);
  assert.equal(useStore.getState().connectors, null, "private connectors must vanish immediately");
  assert.equal(useStore.getState().native, null, "private native identities must vanish immediately");
  assert.equal(useStore.getState().connectorsError, null, "private errors must vanish too");
  const pendingB = [useStore.getState().loadConnectors(), useStore.getState().loadNative()];
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map(c => new Headers(c.init.headers).get("x-sklubot-account")), [a.id, a.id, b.id, b.id]);
  calls[2].resolve(Response.json(publicConnectors)); calls[3].resolve(Response.json(publicNative));
  await Promise.all(pendingB);
  calls[0].resolve(Response.json({ connectors: [privateConnector] })); calls[1].resolve(Response.json(privateNative));
  await Promise.all(pendingA);
  assert.deepEqual(useStore.getState().connectors, []);
  assert.deepEqual(useStore.getState().native, publicNative);
});
