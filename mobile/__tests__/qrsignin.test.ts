import { parseSignInLink } from "../src/lib/qrSignIn";

// Platform item 2: the QR code shown by the web app (server/src/qrsignin.ts signInLink) opens the app on this link.
describe("parseSignInLink", () => {
  const code = "a".repeat(32);
  it("reads the server address and the one-time code", () => {
    expect(parseSignInLink(`sklubot://sign-in?server=${encodeURIComponent("https://bots.example.test")}&code=${code}`)).toEqual({ server: "https://bots.example.test", code });
  });
  it("refuses another scheme, another path, a bad code, a server that is not http(s)", () => {
    expect(parseSignInLink(`https://sign-in?server=https%3A%2F%2Fa.test&code=${code}`)).toBeNull();
    expect(parseSignInLink(`sklubot://relay?server=https%3A%2F%2Fa.test&code=${code}`)).toBeNull();
    expect(parseSignInLink(`sklubot://sign-in?server=https%3A%2F%2Fa.test&code=short`)).toBeNull();
    expect(parseSignInLink(`sklubot://sign-in?server=javascript%3Aalert(1)&code=${code}`)).toBeNull();
    expect(parseSignInLink(`sklubot://sign-in?code=${code}`)).toBeNull();
    expect(parseSignInLink(null)).toBeNull();
  });
  it("drops a path or a trailing slash on the server address", () => {
    expect(parseSignInLink(`sklubot://sign-in?server=${encodeURIComponent("http://192.168.1.20:8787/")}&code=${code}`)?.server).toBe("http://192.168.1.20:8787");
  });
});
